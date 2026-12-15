import { useState } from "react";
import { Minus, Plus, SlidersHorizontal, X } from "lucide-react";
// 仅改变物理页与印刷页的对应关系，不触发重新解析。
export default function OffsetControl({
  page,
  offset,
  count,
  change,
}: {
  page: number;
  offset: number;
  count: number;
  change: (n: number) => void;
}) {
  const [open, toggle] = useState(false),
    [draft, type] = useState(String(offset));
  function set(n: number) {
    const value = Math.min(count - 1, Math.max(-7999, Math.trunc(n)));
    type(String(value));
    change(value);
  }
  return (
    <div className="offset-wrap">
      <button
        className="offset-toggle"
        aria-label="印刷页码偏移量"
        title="校准印刷页码"
        aria-expanded={open}
        onClick={() => {
          type(String(offset));
          toggle(!open);
        }}
      >
        <SlidersHorizontal />
        <span>偏移 </span>
        {offset > 0 ? "+" : ""}
        {offset}
      </button>
      {open && (
        <div
          className="offset-fly"
          onKeyDown={(e) => {
            if (e.key === "Escape") toggle(false);
          }}
        >
          <div className="flex items-center justify-between">
            <b>印刷页码偏移量</b>
            <button
              className="icon"
              aria-label="关闭校准"
              onClick={() => toggle(false)}
            >
              <X />
            </button>
          </div>
          <p>
            PDF 第 {page} 页 ·{" "}
            {page > offset ? "印刷第 " + (page - offset) + " 页" : "前言或封面"}
          </p>
          <div className="flex gap-2 items-center">
            <button
              className="secondary"
              aria-label="减少偏移"
              disabled={offset <= -7999}
              onClick={() => set(offset - 1)}
            >
              <Minus />
            </button>
            <input
              aria-label="偏移页数"
              value={draft}
              onChange={(e) => {
                const s = e.target.value;
                if (!/^[+-]?\d{0,4}$/.test(s)) return;
                type(s);
                if (
                  s &&
                  Number.isInteger(Number(s)) &&
                  Number(s) < count &&
                  Number(s) >= -7999
                )
                  change(Number(s));
              }}
              onBlur={() => type(String(offset))}
              onKeyDown={(e) => {
                if (e.key === "Enter") toggle(false);
              }}
            />
            <button
              className="secondary"
              aria-label="增加偏移"
              disabled={offset === count - 1}
              onClick={() => set(offset + 1)}
            >
              <Plus />
            </button>
            <button className="try" onClick={() => set(0)}>
              归零
            </button>
          </div>
          <p>偏移 = PDF 实际页码 − 印刷页码</p>
        </div>
      )}
    </div>
  );
}
