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

function flatten(categories: Category[], depth = 0): { id: string; label: string }[] {
  return categories.flatMap((c) => [
    { id: c.id, label: `${"— ".repeat(depth)}${c.name}` },
    ...flatten(c.children, depth + 1),
  ]);
}

// Ids of a category and everything nested inside it. These cannot be
// picked as the parent while editing, that would make a loop.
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
}: {
  categories: Category[];
  onEdit: (c: Category) => void;
  onDelete: (c: Category) => void;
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
              <button className="small-btn" onClick={() => onEdit(c)}>
                Edit
              </button>
              <button className="danger small-btn" onClick={() => onDelete(c)}>
                Delete
              </button>
            </span>
          </span>
          {c.children.length > 0 && (
            <CategoryTree categories={c.children} onEdit={onEdit} onDelete={onDelete} />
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
    setConfirm({
      title: "Delete category?",
      message:
        category.children.length > 0
          ? `"${category.name}" has nested categories inside it. Deleting it will also delete them. Categories with events cannot be deleted.`
          : `"${category.name}" will be deleted. Categories with events cannot be deleted.`,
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
            <CategoryTree categories={categories} onEdit={startEdit} onDelete={askDelete} />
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
                : "Leave the parent empty for a top-level category."}
            </p>
          </div>
          <label>
            Category name
            <input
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
