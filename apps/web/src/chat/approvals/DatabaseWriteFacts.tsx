import type { SparkAction } from '@spark-outpost/contracts';

export function DatabaseWriteFacts({
  action,
}: {
  action: Extract<SparkAction, { action: 'db_write' }>;
}) {
  return (
    <div className="sac-db">
      <strong>SQL</strong>
      <pre className="sac-text" dir="ltr">
        <code>{action.sql}</code>
      </pre>
      {action.rows[0]?.field === 'work_items.title' && (
        <span>Also updates the modification time and logs each title change.</span>
      )}
      {action.rows[0]?.field === 'chats.title' && (
        <span>Sets the title manually and turns off automatic naming for these chats.</span>
      )}
      <strong>
        {action.rows.length} {action.rows.length === 1 ? 'row' : 'rows'} affected
      </strong>
      <div className="sac-db-rows">
        {action.rows.map((row) => (
          <dl key={row.id} className="sac-facts">
            <dt>Row</dt>
            <dd>
              <code>{row.id}</code>
            </dd>
            <dt>Field</dt>
            <dd>{row.field}</dd>
            <dt>Before</dt>
            <dd>
              <bdi>{row.before === null ? 'No row' : JSON.stringify(row.before)}</bdi>
            </dd>
            <dt>After</dt>
            <dd>
              <strong>
                <bdi>{row.after === null ? 'Delete row' : JSON.stringify(row.after)}</bdi>
              </strong>
            </dd>
          </dl>
        ))}
      </div>
      <span className="sac-more">
        Only these rows. If they change, Spark will require a new preview.
      </span>
    </div>
  );
}
