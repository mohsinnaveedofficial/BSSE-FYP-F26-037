export default function Notice({ title, children }) {
  return (
    <div
      role="status"
      className="flex gap-2.5 rounded-md border border-[#dcd3b6] bg-[#f7f1de] px-3.5 py-3 text-[12.5px] leading-[1.6] text-[#6d5718]"
    >
      <i className="ri-flask-line mt-0.5 shrink-0 text-[14px]" />
      <div className="min-w-0">
        <p className="text-[12px] font-semibold">{title}</p>
        <div className="mt-1.5 text-[12px] leading-[1.65]">{children}</div>
      </div>
    </div>
  );
}