import PageHeader from "@/components/admin/PageHeader";

// Показывается вместо ошибки 500, если в базе ещё не выполнена нужная миграция.
export default function MigrationNeeded({ title, file }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="card space-y-3 p-6 text-sm" role="alert">
        <p className="font-display text-lg font-bold text-heading">Нужно обновить базу данных</p>
        <p>Для этого раздела в базе ещё не выполнена миграция:</p>
        <p><code className="rounded bg-tint px-2 py-1 font-mono text-xs">supabase/migrations/{file}</code></p>
        <ol className="list-decimal space-y-1 pl-5 text-body/80">
          <li>Откройте Supabase → <b>SQL Editor</b> → New query.</li>
          <li>Вставьте всё содержимое этого файла и нажмите <b>Run</b>.</li>
          <li>Подождите около минуты и обновите страницу.</li>
        </ol>
        <p className="text-xs text-body/60">Миграции выполняются по порядку номеров: сначала все предыдущие, затем эта.</p>
      </div>
    </>
  );
}
