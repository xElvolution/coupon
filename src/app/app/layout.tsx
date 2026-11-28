import AppShell from "@/components/app/AppShell";

// Decides before first paint whether the opening plays, so the app never flashes under it.
const INTRO_GATE = `try{if(sessionStorage.getItem('coupon.intro')==='1'||matchMedia('(prefers-reduced-motion: reduce)').matches||/[?&]nointro/.test(location.search))document.documentElement.classList.add('intro-seen')}catch(e){document.documentElement.classList.add('intro-seen')}`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: INTRO_GATE }} />
      <AppShell>{children}</AppShell>
    </>
  );
}
