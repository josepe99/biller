export type UsersView = "active" | "inactive";

interface UsersStatusTabsProps {
  view: UsersView;
  onChange: (view: UsersView) => void;
  activeCount: number;
  inactiveCount: number;
}

/** Active is the main view; inactive users are one click away, visually secondary. */
export function UsersStatusTabs({ view, onChange, activeCount, inactiveCount }: UsersStatusTabsProps) {
  return (
    <div className="mb-2 flex items-center gap-1 text-sm" role="tablist" aria-label="Estado de usuarios">
      <button
        role="tab"
        aria-selected={view === "active"}
        onClick={() => onChange("active")}
        className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
          view === "active"
            ? "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300"
            : "text-muted-foreground hover:bg-muted"
        }`}
      >
        Activos <span className="ml-1 text-xs opacity-70">{activeCount}</span>
      </button>
      {inactiveCount > 0 && (
        <button
          role="tab"
          aria-selected={view === "inactive"}
          onClick={() => onChange("inactive")}
          className={`rounded-md px-3 py-1.5 text-xs transition-colors ${
            view === "inactive"
              ? "bg-muted font-medium text-foreground"
              : "text-muted-foreground hover:bg-muted"
          }`}
        >
          Inactivos <span className="ml-1 opacity-70">{inactiveCount}</span>
        </button>
      )}
    </div>
  );
}
