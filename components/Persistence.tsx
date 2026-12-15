// 模型、独立搜索密钥和来源共享同一浏览器配置。只在保存时改变存储方式。
export default function Persistence({
  value,
  set,
  long,
}: {
  value: boolean;
  set: (v: boolean) => void;
  long: boolean;
}) {
  return (
    <div className="retention">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        className="origin-row"
        aria-label="长期保存设置"
        onClick={() => set(!value)}
      >
        <span>
          <b>长期保存设置</b>
          <small>
            {value
              ? "本机加密保存全部密钥和来源，重启后可用"
              : long
                ? "保存时将移除长期副本，改为仅本次会话"
                : "仅本次会话，最多 8 小时"}
          </small>
        </span>
        <i aria-hidden="true" />
      </button>
    </div>
  );
}
