"use client";

import { AlertCircle, CheckCircle2, LayoutTemplate, ListChecks, Users } from "lucide-react";
import { useRef, useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import type { AdminNotice } from "@/features/admin/types";
import { TasksPanel } from "./tasks-panel";
import { TemplatesPanel } from "./templates-panel";
import { UsersPanel } from "./users-panel";

type AdminTab = "users" | "templates" | "tasks";

const tabOrder: AdminTab[] = ["users", "templates", "tasks"];

export function AdminConsole({ locale }: { locale: SupportedLocale }) {
  const copy = getAppMessages(locale);
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const tabListRef = useRef<HTMLDivElement>(null);

  const tabs = [
    {
      value: "users" as const,
      label: copy.AdminPage.tabs.users,
      Icon: Users,
    },
    {
      value: "templates" as const,
      label: copy.AdminPage.tabs.templates,
      Icon: LayoutTemplate,
    },
    {
      value: "tasks" as const,
      label: copy.AdminPage.tabs.tasks,
      Icon: ListChecks,
    },
  ];

  function changeTab(nextTab: AdminTab) {
    setActiveTab(nextTab);
    setNotice(null);
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, current: AdminTab) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const currentIndex = tabOrder.indexOf(current);
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (currentIndex + direction + tabOrder.length) % tabOrder.length;
    const nextTab = tabOrder[nextIndex];
    changeTab(nextTab);
    tabListRef.current?.querySelector<HTMLButtonElement>(`[data-admin-tab="${nextTab}"]`)?.focus();
  }

  return (
    <div className="flex min-w-0 flex-col">
      <header className="border-border border-b pb-5">
        <h1 className="text-2xl font-semibold">{copy.AdminPage.title}</h1>
        <p className="text-muted mt-2 max-w-3xl text-sm leading-6">{copy.AdminPage.description}</p>
      </header>

      <div
        ref={tabListRef}
        role="tablist"
        aria-label={copy.AdminPage.tabs.ariaLabel}
        className="no-scrollbar border-border flex w-full min-w-0 gap-1 overflow-x-auto border-b py-2"
      >
        {tabs.map(({ value, label, Icon }) => {
          const selected = value === activeTab;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              id={`admin-tab-${value}`}
              data-admin-tab={value}
              aria-selected={selected}
              aria-controls="admin-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => changeTab(value)}
              onKeyDown={(event) => handleTabKeyDown(event, value)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium transition-colors ${
                selected
                  ? "bg-foreground text-white"
                  : "text-muted hover:bg-surface hover:text-foreground"
              }`}
            >
              <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div aria-live="polite" className="min-h-12 py-3">
        {notice ? (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            className="border-border bg-surface inline-flex max-w-full items-start gap-2 rounded-md border px-3 py-2.5 text-sm"
          >
            {notice.kind === "success" ? (
              <CheckCircle2 aria-hidden="true" size={16} className="text-accent mt-0.5 shrink-0" />
            ) : (
              <AlertCircle aria-hidden="true" size={16} className="text-accent mt-0.5 shrink-0" />
            )}
            <span className="break-words">{notice.message}</span>
          </p>
        ) : null}
      </div>

      <section
        id="admin-panel"
        role="tabpanel"
        aria-labelledby={`admin-tab-${activeTab}`}
        className="min-w-0"
      >
        {activeTab === "users" ? (
          <UsersPanel locale={locale} onNotice={setNotice} />
        ) : activeTab === "templates" ? (
          <TemplatesPanel locale={locale} onNotice={setNotice} />
        ) : (
          <TasksPanel locale={locale} />
        )}
      </section>
    </div>
  );
}
