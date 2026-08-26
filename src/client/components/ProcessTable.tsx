import type { ProcessSnapshot } from '../../shared/types/core.js';
import { formatBytes, formatPercent } from '../lib/format.js';
import { EmptyState } from './primitives.js';

/**
 * Top memory consumers.
 *
 * The backend only ever sends pid, redacted executable name, memory, and CPU
 * seconds — no command lines, arguments, owners, or environment data — so there
 * is nothing here to hide at render time.
 */
export function ProcessTable({ snapshot }: { snapshot: ProcessSnapshot }) {
  if (!snapshot.available || snapshot.top.length === 0) {
    return <EmptyState>{snapshot.source.note ?? 'Process data is not available.'}</EmptyState>;
  }

  return (
    <table className="table">
      <caption className="visually-hidden">
        Top {snapshot.top.length} processes by working-set memory
      </caption>
      <thead>
        <tr>
          <th scope="col">Process</th>
          <th scope="col" className="num">
            PID
          </th>
          <th scope="col" className="num">
            Memory
          </th>
          <th scope="col" className="num">
            Share
          </th>
        </tr>
      </thead>
      <tbody>
        {snapshot.top.map((entry) => (
          <tr key={entry.pid} className={entry.isBraniac ? 'is-self' : undefined}>
            <td>
              {entry.name}
              {entry.isBraniac && <span className="table__self">braniac</span>}
            </td>
            <td className="num">{entry.pid}</td>
            <td className="num">{formatBytes(entry.memoryBytes)}</td>
            <td className="num">{formatPercent(entry.memoryPercent)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
