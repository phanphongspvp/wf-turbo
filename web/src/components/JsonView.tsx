export function JsonView({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span>—</span>;
  return (
    <pre style={{ maxHeight: 220, overflow: 'auto', fontSize: 12 }}>{JSON.stringify(value, null, 2)}</pre>
  );
}
