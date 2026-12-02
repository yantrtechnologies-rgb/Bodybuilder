import { useState, type ComponentType, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import { Button, Confirm, Empty, ErrorNote, Field, Loading, Modal } from './ui';

export interface FieldDef {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'select' | 'textarea' | 'checkbox';
  options?: { value: string | number; label: string }[];
  required?: boolean;
  hint?: string;
  wide?: boolean;
  initial?: string | boolean;
  step?: string;
}
export interface ColumnDef<T> { label: string; render: (row: T) => ReactNode; right?: boolean }

type Values = Record<string, string | boolean>;

/** A list with add / edit / delete for one kind of record. Most back-office pages are one of these. */
export default function Resource<T extends { id: number }>({ path, noun, columns, fields, canWrite = true, icon, emptyText, rowActions, header, filter, onChanged }: {
  path: string;
  noun: string;
  columns: ColumnDef<T>[];
  fields: FieldDef[];
  canWrite?: boolean;
  icon?: ComponentType<{ size?: number | string }>;
  emptyText?: string;
  rowActions?: (row: T, reload: () => void) => ReactNode;
  header?: (rows: T[]) => ReactNode;
  filter?: (row: T) => boolean;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<T[]>(path);
  const [editing, setEditing] = useState<T | 'new' | null>(null);
  const [v, setV] = useState<Values>({});
  const [removing, setRemoving] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (row: T | 'new') => {
    const src = row === 'new' ? null : (row as unknown as Record<string, unknown>);
    setV(Object.fromEntries(fields.map((f) => [f.key, f.type === 'checkbox' ? (src ? Boolean(src[f.key]) : f.initial !== false) : src?.[f.key] == null ? (src ? '' : String(f.initial ?? '')) : String(src[f.key])])));
    setEditing(row);
  };
  const done = () => { reload(); onChanged?.(); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editing === 'new') await api.post(path, v); else await api.put(`${path}/${(editing as T).id}`, v);
      toast(`${noun} saved`);
      setEditing(null);
      done();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  const rows = (data ?? []).filter(filter ?? (() => true));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">{header?.(rows)}</div>
        {canWrite && <Button onClick={() => open('new')}><Plus size={16} /> Add {noun.toLowerCase()}</Button>}
      </div>

      {loading ? <Loading /> : rows.length === 0 ? (
        <div className="card"><Empty icon={icon} title={`No ${noun.toLowerCase()}s yet`} text={emptyText} action={canWrite && <Button size="sm" onClick={() => open('new')}>Add the first one</Button>} /></div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full">
            <thead><tr>{columns.map((c) => <th key={c.label} className={`th ${c.right ? 'text-right' : ''}`}>{c.label}</th>)}<th className="th" /></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  {columns.map((c) => <td key={c.label} className={`td ${c.right ? 'text-right tabular-nums' : ''}`}>{c.render(row)}</td>)}
                  <td className="td w-px whitespace-nowrap text-right">
                    {rowActions?.(row, done)}
                    {canWrite && <>
                      <button onClick={() => open(row)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Edit"><Pencil size={15} /></button>
                      <button onClick={() => setRemoving(row)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Delete"><Trash2 size={15} /></button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? `Add ${noun.toLowerCase()}` : `Edit ${noun.toLowerCase()}`}
        footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" form="resource-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></>}
      >
        <form id="resource-form" onSubmit={save} className="grid grid-cols-2 gap-4">
          {fields.map((f) => {
            const value = v[f.key];
            const set = (next: string | boolean) => setV((prev) => ({ ...prev, [f.key]: next }));
            if (f.type === 'checkbox') return <label key={f.key} className="col-span-2 flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} /> {f.label}</label>;
            return (
              <Field key={f.key} label={f.label} hint={f.hint} className={f.wide || f.type === 'textarea' ? 'col-span-2' : 'col-span-2 sm:col-span-1'}>
                {f.type === 'select' ? (
                  <select className="input" required={f.required} value={String(value ?? '')} onChange={(e) => set(e.target.value)}>
                    {!f.required && <option value="">—</option>}
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : f.type === 'textarea' ? (
                  <textarea className="input" rows={4} required={f.required} value={String(value ?? '')} onChange={(e) => set(e.target.value)} />
                ) : (
                  <input className="input" type={f.type ?? 'text'} required={f.required} min={f.type === 'number' ? 0 : undefined} step={f.step ?? (f.type === 'number' ? 'any' : undefined)} inputMode={f.type === 'number' ? 'decimal' : undefined} value={String(value ?? '')} onChange={(e) => set(e.target.value)} />
                )}
              </Field>
            );
          })}
        </form>
      </Modal>

      <Confirm open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete this ${noun.toLowerCase()}?`} message="This cannot be undone."
        onConfirm={async () => { try { await api.del(`${path}/${removing!.id}`); toast(`${noun} deleted`); done(); } catch (e) { toast((e as Error).message, 'bad'); } finally { setRemoving(null); } }} />
    </>
  );
}

export const opts = (list: string[]) => list.map((x) => ({ value: x, label: x }));
