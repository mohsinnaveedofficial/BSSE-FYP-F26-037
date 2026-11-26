import Link from "next/link";

export default function Logo({ dark = false }) {
  const bar = `h-[17px] w-[4px] rounded-[1px] bg-[#0c1210] ${dark ? "opacity-85" : ""}`;
  return (
    <Link href="/" className="group flex items-center gap-2.5 cursor-pointer" aria-label="OpsIntel home">
      <span className="relative flex h-7 w-7 items-end justify-center gap-[3px]">
        <span className="h-[10px] w-[4px] rounded-[1px] bg-[#0f5f4f] transition-all group-hover:h-[16px]" />
        <span className={bar} />
        <span className={bar.replace("h-[17px]", "h-[23px]")} />
      </span>
      <span className={`text-[17px] font-semibold tracking-[-0.02em] ${dark ? "text-[#f4f2ec]" : "text-[#0c1210]"}`}>
        Ops<span className="font-normal opacity-70">Intel</span>
      </span>
    </Link>
  );
}