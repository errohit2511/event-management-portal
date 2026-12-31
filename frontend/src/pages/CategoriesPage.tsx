import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Category } from "../api";
import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Loading,
  SuccessAlert,
  type ConfirmState,
} from "../components/ui";
import RowActions from "../components/RowActions";

function flatten(categories: Category[], depth = 0): { id: string; label: string }[] {
  return categories.flatMap((c) => [
    {
      id: c.id,
      label: `${"\u00a0\u00a0\u00a0".repeat(depth)}${depth > 0 ? "\u203a " : ""}${c.name}`,
    },
    ...flatten(c.children, depth + 1),
  ]);
}

// Names from the top category down to the given one, so the form can
// show where a new category will sit: Technology, then Conferences,
// then the new one.
function pathTo(categories: Category[], id: string): string[] | null {
  for (const c of categories) {
    if (c.id === id) return [c.name];
    const below = pathTo(c.children, id);
    if (below) return [c.name, ...below];
  }
  return null;
}

// Ids of a category and everything nested inside it. These cannot be
// picked as the parent while editing, that would make a loop.
function countEvents(category: Category): number {
  return (
    (category.eventCount ?? 0) +
    category.children.reduce((sum, child) => sum + countEvents(child), 0)
  );
}

function subtreeIds(category: Category): Set<string> {
  const ids = new Set<string>([category.id]);
  for (const child of category.children) {
    for (const id of subtreeIds(child)) ids.add(id);
  }
  return ids;
}

function CategoryTree({
  categories,
  onEdit,
  onDelete,
  onAddSub,
}: {
  categories: Category[];
  onEdit: (c: Category) => void;
  onDelete: (c: Category) => void;
  onAddSub: (c: Category) => void;
}) {
  return (
    <ul className="tree">
      {categories.map((c) => (
        <li key={c.id}>
          <span className="tree-row">
            <span className="cat-name">
              <span className="cat-dot" aria-hidden="true" />
              <strong>{c.name}</strong>
              <span className="muted small">
                /{c.slug} · {c.eventCount ?? 0} event
                {(c.eventCount ?? 0) === 1 ? "" : "s"}
              </span>
            </span>
            <span className="tree-actions">
              <RowActions
                label={c.name}
                actions={[
                  { label: "Add subcategory", icon: "add", inline: true, onClick: () => onAddSub(c) },
                  { label: "Edit", icon: "edit", inline: true, onClick: () => onEdit(c) },
                  { label: "Delete", icon: "delete", danger: true, onClick: () => onDelete(c) },
                ]}
              />
            </span>
          </span>
          {c.children.length > 0 && (
            <CategoryTree categories={c.children} onEdit={onEdit} onDelete={onDelete} onAddSub={onAddSub} />
          )}
        </li>
      ))}
    </ul>
  );
}

export default function CategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    setLoading(true);
    api<{ categories: Category[] }>("/api/categories")
      .then((d) => {
        setCategories(d.categories);
        setError("");
      })
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Could not load categories")
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  function startEdit(category: Category) {
    setEditing(category);
    setName(category.name);
    setParentId(category.parentId ?? "");
    setError("");
    setSuccess("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // Add subcategory on a tree row opens the same form with that
  // category already picked as the parent, so nesting is one click
  // instead of hunting through the parent dropdown.
  function startAddSub(parent: Category) {
    setEditing(null);
    setName("");
    setParentId(parent.id);
    setError("");
    setSuccess("");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => nameRef.current?.focus(), 350);
  }

  function cancelEdit() {
    setEditing(null);
    setName("");
    setParentId("");
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (editing) {
        await api(`/api/categories/${editing.id}`, {
          method: "PUT",
          body: { name: name.trim(), parentId: parentId || null },
        });
        setSuccess(`Category "${name.trim()}" was updated.`);
        setEditing(null);
      } else {
        await api("/api/categories", {
          method: "POST",
          body: { name: name.trim(), parentId: parentId || null },
        });
        setSuccess(
          parentId
            ? `Category "${name.trim()}" was added inside the selected parent.`
            : `Category "${name.trim()}" was added.`
        );
      }
      setName("");
      setParentId("");
      load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editing
            ? "Could not update category"
            : "Could not add category"
      );
    } finally {
      setBusy(false);
    }
  }

  function askDelete(category: Category) {
    const inside = subtreeIds(category).size - 1;
    const events = countEvents(category);
    setConfirm({
      title: "Delete category?",
      message:
        events > 0
          ? `"${category.name}" has ${events} event${events === 1 ? "" : "s"} in it${inside > 0 ? `, counting its ${inside} nested categor${inside === 1 ? "y" : "ies"}` : ""}. It cannot be deleted until those events are moved or deleted. Nothing will be removed now.`
          : inside > 0
            ? `"${category.name}" has ${inside} nested categor${inside === 1 ? "y" : "ies"} inside it and no events. Deleting it will also delete ${inside === 1 ? "that nested category" : "all of them"}.`
            : `"${category.name}" will be deleted. It has no nested categories and no events.`,
      confirmLabel: "Delete category",
      danger: true,
      onConfirm: () => void remove(category),
    });
  }

  async function remove(category: Category) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(`/api/categories/${category.id}`, { method: "DELETE" });
      setConfirm(null);
      if (editing?.id === category.id) cancelEdit();
      setSuccess(`Category "${category.name}" was deleted.`);
      load();
    } catch (e) {
      setConfirm(null);
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="page-head">
        <div>
          <h2>Categories</h2>
          <p>
            Categories can be nested. Add one here, or use Edit on any
            category to rename it or move it under another parent.
          </p>
        </div>
      </div>
      <ErrorAlert message={error} />
      <SuccessAlert message={success} />
      <div className="categories-layout">
        <div className="card">
          <div className="form-section-head">
            <h3>Category tree</h3>
            <p>Nested categories are shown indented under their parent.</p>
          </div>
          {loading ? (
            <Loading label="Loading categories..." />
          ) : categories.length === 0 ? (
            <EmptyState
              title="No categories yet"
              hint="Add the first category using the form."
            />
          ) : (
            <CategoryTree categories={categories} onEdit={startEdit} onDelete={askDelete} onAddSub={startAddSub} />
          )}
        </div>
        <form
          className="card form categories-side"
          onSubmit={submit}
          ref={formRef}
        >
          <div className="form-section-head" style={{ marginBottom: 0 }}>
            <h3>{editing ? "Edit category" : "Add category"}</h3>
            <p>
              {editing
                ? "Change the name or move it under another parent."
                : "Pick a parent to nest it inside another category, or leave the parent empty for a top-level category. You can also use Add subcategory on any row in the tree."}
            </p>
          </div>
          <label>
            Category name
            <input
              ref={nameRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={80}
              placeholder="e.g. Workshops"
            />
          </label>
          <label>
            Parent category (optional)
            <select value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">No parent (top level)</option>
              {flatten(categories)
                .filter((c) => !editing || !subtreeIds(editing).has(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
            </select>
          </label>
          <p className="muted small parent-help">
            This parent list comes from the categories you have
            created. It is not fixed. A new category shows up in
            this list as soon as you add it, so the next one can go
            inside it.
          </p>
          <div className="parent-preview" aria-live="polite">
            <span className="muted small">Where it will sit</span>
            <strong>
              {[
                ...(parentId ? (pathTo(categories, parentId) ?? []) : ["Top level"]),
                name.trim() || "New category",
              ].join(" \u203a ")}
            </strong>
          </div>
          <button className="primary" disabled={busy}>
            {busy ? "Saving..." : editing ? "Save changes" : "Add category"}
          </button>
          {editing && (
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={cancelEdit}
            >
              Cancel
            </button>
          )}
        </form>
      </div>
      <ConfirmDialog
        state={confirm}
        busy={busy}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
