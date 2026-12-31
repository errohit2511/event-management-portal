import { useCallback, useEffect, useState } from "react";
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

function CategoryTree({
  categories,
  onDelete,
}: {
  categories: Category[];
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
            <button className="danger small-btn" onClick={() => onDelete(c)}>
              Delete
            </button>
          </span>
          {c.children.length > 0 && (
            <CategoryTree categories={c.children} onDelete={onDelete} />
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api("/api/categories", {
        method: "POST",
        body: { name: name.trim(), parentId: parentId || null },
      });
      setSuccess(
        parentId
          ? `Category "${name.trim()}" was added inside the selected parent.`
          : `Category "${name.trim()}" was added.`
      );
      setName("");
      setParentId("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add category");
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
            Categories can be nested. Pick a parent to add a category inside
            another category.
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
            <CategoryTree categories={categories} onDelete={askDelete} />
          )}
        </div>
        <form className="card form categories-side" onSubmit={submit}>
          <div className="form-section-head" style={{ marginBottom: 0 }}>
            <h3>Add category</h3>
            <p>Leave the parent empty for a top-level category.</p>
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
              {flatten(categories).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Saving..." : "Add category"}
          </button>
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
