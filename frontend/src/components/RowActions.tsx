import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface RowAction {
  label: string;
  icon: "view" | "edit" | "publish" | "unpublish" | "delete" | "restore" | "add" | "detail";
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  // Everyday safe actions stay visible as small icon buttons.
  // Everything else, and anything destructive, goes in the menu.
  inline?: boolean;
  // Publish/Unpublish/Restore are used often enough to deserve a
  // small labelled button outside the menu, not just an icon.
  showLabel?: boolean;
  tone?: "primary" | "neutral";
}

const ICONS: Record<RowAction["icon"], React.ReactNode> = {
  view: (<><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>),
  edit: (<><path d="M17 3a2.8 2.8 0 1 1 4 4L8 20l-5 1 1-5Z" /></>),
  publish: (<><path d="M12 19V5M6 11l6-6 6 6" /></>),
  unpublish: (<><path d="M3 3l18 18" /><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17.6 17.6 0 0 1-3.2 3.7M6.6 6.9A16.9 16.9 0 0 0 2 12s3.5 6 10 6a9.7 9.7 0 0 0 4-.9" /></>),
  delete: (<><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" /></>),
  restore: (<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>),
  add: (<><path d="M12 5v14M5 12h14" /></>),
  detail: (<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>),
};

function ActionIcon({ name }: { name: RowAction["icon"] }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  opensUp: boolean;
}

// One row-action pattern for every table: one or two everyday
// actions as icon buttons with tooltips, the rest behind a three
// dot menu. Destructive actions live in the menu in red, so they
// are never one stray click away.
//
// The menu is rendered in a portal with a light backdrop. That
// keeps it clear of the table's sideways scroll box and sticky
// columns, lets it align to the button without spilling off the
// screen, and makes the row behind it recede instead of fighting
// with the menu text.
export default function RowActions({ actions, label }: { actions: RowAction[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPosition>({ top: 0, left: 0, width: 208, opensUp: false });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inline = actions.filter((a) => a.inline);
  const menu = actions.filter((a) => !a.inline);

  const placeMenu = () => {
    const button = buttonRef.current;
    if (!button) return;

    const rect = button.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const edge = 12;
    const width = Math.min(208, viewportWidth - edge * 2);
    const separatorCount = menu.some(
      (action, index) => action.danger && index > 0 && !menu[index - 1].danger,
    ) ? 1 : 0;
    const estimatedHeight = menu.length * 44 + separatorCount * 11 + 12;
    const measuredHeight = menuRef.current?.offsetHeight || estimatedHeight;
    const spaceBelow = viewportHeight - rect.bottom - edge;
    const opensUp = spaceBelow < measuredHeight + 6 && rect.top > spaceBelow;
    const preferredTop = opensUp
      ? rect.top - measuredHeight - 6
      : rect.bottom + 6;
    const top = Math.min(
      Math.max(edge, preferredTop),
      Math.max(edge, viewportHeight - measuredHeight - edge),
    );
    const preferredLeft = rect.right - width;
    const left = Math.min(
      Math.max(edge, preferredLeft),
      Math.max(edge, viewportWidth - width - edge),
    );

    setPos({ top, left, width, opensUp });
  };

  useLayoutEffect(() => {
    if (open) placeMenu();
    // The menu content is fixed for this row; placement only needs
    // to run when it opens and once its real height is available.
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onResize = () => placeMenu();

    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!open) placeMenu();
    setOpen((value) => !value);
  };

  return (
    <span className={`row-actions-menu${inline.some((a) => a.showLabel) ? " has-labelled-action" : ""}`}>
      {inline.map((a) => (
        <button
          key={a.label}
          type="button"
          className={a.showLabel
            ? `inline-action-btn ${a.tone ?? "neutral"}`
            : "icon-btn"}
          disabled={a.disabled}
          title={a.title ?? a.label}
          aria-label={`${a.label} ${label}`}
          onClick={(e) => { e.stopPropagation(); a.onClick(); }}
        >
          <ActionIcon name={a.icon} />
          {a.showLabel && <span>{a.label}</span>}
        </button>
      ))}
      {menu.length > 0 && (
        <>
          <button
            ref={buttonRef}
            type="button"
            className={`icon-btn${open ? " is-open" : ""}`}
            title="More actions"
            aria-label={`More actions for ${label}`}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={toggle}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" />
            </svg>
          </button>
          {open && createPortal(
            <>
              <button
                type="button"
                className="action-menu-backdrop"
                aria-label="Close actions menu"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  buttonRef.current?.focus();
                }}
              />
              <div
                ref={menuRef}
                className={`action-menu${pos.opensUp ? " opens-up" : ""}`}
                role="menu"
                aria-label={`Actions for ${label}`}
                style={{ top: pos.top, left: pos.left, width: pos.width }}
                onClick={(e) => e.stopPropagation()}
              >
                {menu.map((a, i) => (
                  <span className="action-menu-item-wrap" key={a.label}>
                    {a.danger && i > 0 && !menu[i - 1].danger && (
                      <span className="action-menu-sep" aria-hidden="true" />
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className={a.danger ? "danger" : ""}
                      disabled={a.disabled}
                      title={a.title}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(false);
                        a.onClick();
                      }}
                    >
                      <span className="action-menu-icon" aria-hidden="true">
                        <ActionIcon name={a.icon} />
                      </span>
                      <span className="action-menu-label">{a.label}</span>
                    </button>
                  </span>
                ))}
              </div>
            </>,
            document.body,
          )}
        </>
      )}
    </span>
  );
}
