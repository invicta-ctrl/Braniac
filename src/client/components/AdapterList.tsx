import type { AdapterHealth } from '../../shared/types/core.js';
import { formatRelative } from '../lib/format.js';
import { adapterTone } from '../lib/metrics.js';
import { StatusDot } from './primitives.js';

/**
 * Adapter health.
 *
 * Adapters that have no implementation in this slice appear as `disabled` or
 * `unconfigured` with the reason spelled out — never as a healthy integration
 * that does not exist.
 */
export function AdapterList({ adapters }: { adapters: AdapterHealth[] }) {
  return (
    <table className="table">
      <caption className="visually-hidden">Adapter health</caption>
      <thead>
        <tr>
          <th scope="col">Adapter</th>
          <th scope="col">Status</th>
          <th scope="col">Detail</th>
          <th scope="col" className="num">
            Last data
          </th>
        </tr>
      </thead>
      <tbody>
        {adapters.map((adapter) => (
          <tr key={adapter.id}>
            <td>
              <StatusDot tone={adapterTone(adapter.status)} label={`${adapter.label} ${adapter.status}`} />{' '}
              {adapter.label}
              {adapter.required && <span className="table__self">required</span>}
            </td>
            <td>{adapter.status}</td>
            <td>{adapter.lastError ?? adapter.detail ?? '—'}</td>
            <td className="num">{formatRelative(adapter.lastSuccessAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
