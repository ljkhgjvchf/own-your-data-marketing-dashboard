/**
 * OpenUI components for the AI Chat page. Each one draws with the dashboard's own helpers from
 * web/app.js (kpi, xy, card, table, the ECharts style and colours), so an answer looks like a page
 * of this dashboard. Those helpers are globals of app.js; this file only runs inside that page.
 */
/* global kpi, xy, card, table, eur, num, pct, xx, esc, PAL, CH, queue, echarts */
import { createLibrary, defineComponent, useTriggerAction } from "@openuidev/react-lang";
import { useEffect, useRef } from "react";
import { z } from "zod/v4";

const Format = z.enum(["eur", "num", "pct", "x"]);
const FMT = { eur: (v) => eur(v, Math.abs(v) < 100 ? 2 : 0), num: (v) => num(v), pct: (v) => pct(v), x: (v) => xx(v) };

/**
 * Renders an app.js HTML string and starts the ECharts it queued. The HTML is built inside the
 * effect so the chart queue is filled and drained in one go, and each answer owns its charts
 * (app.js flush() would dispose every chart on the page).
 */
function Html({ make, deps }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.innerHTML = make();
    const mine = [];
    for (const [id, opt] of queue.splice(0)) {
      const node = el.querySelector("#" + id);
      if (!node) continue;
      const c = echarts.init(node, null, { renderer: "svg" });
      c.setOption(opt);
      mine.push(c);
    }
    const onResize = () => mine.forEach((c) => c.resize());
    addEventListener("resize", onResize);
    return () => { removeEventListener("resize", onResize); mine.forEach((c) => c.dispose()); };
  }, [JSON.stringify(deps)]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} style={{ display: "contents" }} />;
}

// A series named like a channel ("Meta Ads", "Google Ads", "Email"…) keeps that channel's colour.
const chColor = (name) => Object.values(CH).find(([label]) => label === name)?.[1];
const colorOf = (name, i) => chColor(name) ?? PAL[i % PAL.length];
const propsOf = (node) => node.props;

const Insight = defineComponent({
  name: "Insight",
  description: "The answer in 1-2 short sentences with the numbers that matter. tone: good | bad | neutral.",
  props: z.object({ title: z.string(), text: z.string(), tone: z.enum(["good", "bad", "neutral"]).optional() }),
  component: ({ props }) => (
    <div className="ic-card" style={{ borderLeftColor: props.tone === "good" ? "var(--good)" : props.tone === "bad" ? "var(--bad)" : "var(--accent)" }}>
      <b style={{ fontSize: 15, fontWeight: 600 }}>{props.title}</b>
      <div style={{ color: "var(--text2)", fontSize: 13, lineHeight: 1.5 }}>{props.text}</div>
    </div>
  ),
});

const Kpi = defineComponent({
  name: "Kpi",
  description: "One headline number with its change vs the previous period (pass previous) and its target status (pass target). better: up if higher is good, down for costs.",
  props: z.object({ label: z.string(), value: z.number(), format: Format, previous: z.number().optional(), target: z.number().optional(), better: z.enum(["up", "down"]).optional(), note: z.string().optional() }),
  component: ({ props: p }) => <Html deps={p} make={() => kpi({ lbl: esc(p.label), cur: p.value, prev: p.previous, target: p.target, better: p.better ?? "up", fmt: FMT[p.format], meta: p.note ? esc(p.note) : "" })} />,
});

const KpiRow = defineComponent({
  name: "KpiRow",
  description: "2 to 4 Kpi cards side by side. Put it right after the Insight when the answer has headline numbers.",
  props: z.object({ items: z.array(Kpi.ref) }),
  component: ({ props, renderNode }) => <div className={`grid g${Math.min(Math.max(props.items.length, 2), 4)}`}>{renderNode(props.items)}</div>,
});

const Series = defineComponent({
  name: "Series",
  description: "One series in a ChartCard: values in the same order as the labels. kind: bar (default) or line. Name channels exactly like the data (\"Meta Ads\", \"Google Ads\") to keep their colours.",
  props: z.object({ name: z.string(), values: z.array(z.number()), kind: z.enum(["bar", "line"]).optional() }),
  component: () => null,
});

const ChartCard = defineComponent({
  name: "ChartCard",
  description: "Bar and/or line chart in a card. Categories (campaigns, channels) or time (the trend labels). stacked adds bars on top of each other. All series share one format.",
  props: z.object({ title: z.string(), labels: z.array(z.string()), series: z.array(Series.ref), format: Format, stacked: z.boolean().optional(), note: z.string().optional() }),
  component: ({ props: p }) => {
    const series = p.series.map(propsOf).map((s, i) => ({ name: s.name, data: s.values, type: s.kind === "line" ? "line" : "bar", color: colorOf(s.name, i) }));
    // One bar series over channels ("revenue by channel"): each bar takes its channel's colour, like the rest of the site.
    if (series.length === 1 && series[0].type === "bar" && p.labels.some(chColor)) {
      series[0].data = series[0].data.map((v, i) => ({ value: v, itemStyle: { color: chColor(p.labels[i]) ?? series[0].color, borderRadius: [4, 4, 0, 0] } }));
    }
    return <Html deps={[p.title, p.labels, series, p.format, p.stacked, p.note]} make={() => card(esc(p.title), xy({ x: p.labels, series, y: p.format, stack: p.stacked ? "s" : undefined }), p.note ? esc(p.note) : "")} />;
  },
});

const TableCard = defineComponent({
  name: "TableCard",
  description: "A table in a card, for 3+ items with 2+ numbers each (campaigns with cost, sales, ROAS). formats has one entry per column: text for names, else eur | num | pct | x.",
  props: z.object({ title: z.string(), columns: z.array(z.string()), formats: z.array(z.enum(["text", "eur", "num", "pct", "x"])), rows: z.array(z.array(z.union([z.string(), z.number()]))), note: z.string().optional() }),
  component: ({ props: p }) => {
    const cols = p.columns.map((l, i) => ({ k: "c" + i, l: esc(l), al: p.formats[i] === "text" ? "l" : "", f: FMT[p.formats[i]] }));
    const data = p.rows.map((r) => Object.fromEntries(r.map((v, i) => ["c" + i, v])));
    return <Html deps={p} make={() => card(esc(p.title), table(cols, data), p.note ? esc(p.note) : "")} />;
  },
});

const FollowUps = defineComponent({
  name: "FollowUps",
  description: "2 or 3 next questions the user can tap. Always end the answer with it.",
  props: z.object({ questions: z.array(z.string()) }),
  component: function FollowUpsView({ props }) {
    const ask = useTriggerAction();
    return <div className="ai-follow">{props.questions.map((q) => <button key={q} type="button" onClick={() => ask(q)}>{q}</button>)}</div>;
  },
});

const Grid = defineComponent({
  name: "Grid",
  description: "Puts 2 cards side by side on wide screens.",
  props: z.object({ children: z.array(z.union([ChartCard.ref, TableCard.ref, Insight.ref])) }),
  component: ({ props, renderNode }) => <div className="grid g2">{renderNode(props.children)}</div>,
});

const Answer = defineComponent({
  name: "Answer",
  description: "The root of every answer: blocks stacked top to bottom.",
  props: z.object({ blocks: z.array(z.union([Insight.ref, KpiRow.ref, Grid.ref, ChartCard.ref, TableCard.ref, FollowUps.ref])) }),
  component: ({ props, renderNode }) => <div className="ai-answer">{renderNode(props.blocks)}</div>,
});

export const library = createLibrary({
  root: "Answer",
  components: [Answer, Insight, KpiRow, Kpi, Grid, ChartCard, Series, TableCard, FollowUps],
});
