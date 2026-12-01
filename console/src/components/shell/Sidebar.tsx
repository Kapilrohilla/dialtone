"use client";

import { BookOpen, Bot, CircleHelp, MessagesSquare, GitBranch, Headset, History, LayoutDashboard, ListChecks, LogOut, Plug, Radio, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import { Chip } from "@/components/ui";
import { useKnowledgeList, useLiveCalls, useLogoUrl, useLogout, useMe, useProjectName, useQuestionSummary } from "@/lib/queries";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./Sidebar.module.css";

const NAV: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: "/", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/agents", label: "Agents", Icon: Bot },
  { href: "/workflows", label: "Workflows", Icon: GitBranch },
  { href: "/knowledge", label: "Knowledge base", Icon: BookOpen },
  { href: "/questions", label: "Caller questions", Icon: MessagesSquare },
  { href: "/dispositions", label: "Dispositions", Icon: ListChecks },
  { href: "/live", label: "Live calls", Icon: Radio },
  { href: "/calls", label: "Call history", Icon: History },
  { href: "/integrations", label: "Integrations", Icon: Plug },
  { href: "/settings", label: "Settings", Icon: Settings },
];

const DOCS_URL = "https://kapilrohilla.github.io/dialtone/docs/";
const SUPPORT_URL = "https://github.com/Kapilrohilla/dialtone/issues";

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

/** "Northwind Car Rentals" → "NC", "Kapil" → "K". */
export function initials(name: string | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

export function Sidebar() {
  const pathname = usePathname();
  const { data: me } = useMe();
  const projectName = useProjectName();
  const logoUrl = useLogoUrl();
  // The Live calls screen polls faster itself. A signed-out poll here only empties the count.
  const live = useLiveCalls(pathname === "/live" ? 0 : 10_000, { signInRedirect: false });
  const logout = useLogout();
  const liveCount = live.isError ? 0 : (live.data?.length ?? 0);
  const questions = useQuestionSummary();
  const questionCount = questions.data?.show_count ? questions.data.needs_review : 0;
  const inKnowledge = isActive(pathname, "/knowledge");

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <span className={styles.logo} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small same-origin file; next/image adds nothing here */}
          {logoUrl ? <img src={logoUrl} alt="" className={styles.logoImage} /> : initials(projectName)}
        </span>
        <div className={styles.brandText}>
          <p className={styles.project}>{projectName}</p>
          {me && <p className={styles.workspace}>{me.workspace.name}</p>}
        </div>
      </div>
      <nav aria-label="Main" className={styles.nav}>
        {NAV.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link key={href} href={href} className={styles.item} aria-current={active ? "page" : undefined}>
              <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              <span className={styles.label}>{label}</span>
              {href === "/live" && liveCount >= 1 && (
                <Chip tone="amber" className={styles.count}>
                  <span className="mono">{liveCount}</span>
                </Chip>
              )}
              {href === "/questions" && questionCount >= 1 && (
                <Chip tone="amber" className={styles.count}>
                  <span className="mono">{questionCount}</span>
                </Chip>
              )}
              {href === "/integrations" && (
                <Chip tone="muted" className={styles.count}>
                  Soon
                </Chip>
              )}
            </Link>
          );
        }).flatMap((link, i) => (NAV[i].href === "/knowledge" && inKnowledge ? [link, <KnowledgeLinks key="knowledge-sub" pathname={pathname} />] : [link]))}
      </nav>
      <div className={styles.footer}>
        <a href={DOCS_URL} target="_blank" rel="noopener noreferrer" className={styles.item}>
          <CircleHelp size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.label}>Documentation</span>
        </a>
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className={styles.item}>
          <Headset size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.label}>Support</span>
        </a>
        <ThemeToggle />
        <button type="button" className={`${styles.item} ${styles.logout}`} onClick={() => logout.mutate()} disabled={logout.isPending}>
          <LogOut size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.label}>Log out</span>
        </button>
      </div>
    </aside>
  );
}

const SHOWN_DOCS = 3;

/** Under Knowledge base while it is open: the FAQ first, then the documents people wrote. */
function KnowledgeLinks({ pathname }: { pathname: string }) {
  const { data: docs } = useKnowledgeList();
  const more = (docs?.length ?? 0) - SHOWN_DOCS;
  return (
    <div className={styles.sub} role="group" aria-label="Knowledge">
      <Link href="/knowledge/faq" className={styles.subItem} aria-current={pathname === "/knowledge/faq" ? "page" : undefined}>
        FAQ
      </Link>
      {docs?.slice(0, SHOWN_DOCS).map((d) => (
        <Link key={d.id} href={`/knowledge?doc=${d.id}`} className={styles.subItem}>
          {d.title}
        </Link>
      ))}
      {more > 0 && (
        <Link href="/knowledge" className={`${styles.subItem} ${styles.subMore}`}>
          {more} more
        </Link>
      )}
    </div>
  );
}
