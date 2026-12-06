import { Uml, type UmlOpts, type UmlSpec } from './uml.ts';

/**
 * A UML diagram from a description: use cases, classes, states or activities. Pass `{ narrow: true }` for the phone
 * version of the same description. Call `check()` to fail on any overlap, or `problems()` to get them all.
 *
 * @example
 * const s = new Scene({ view: 'front', size: [420, 200] });
 * s.add(uml({
 *   kind: 'state', name: 'Door',
 *   nodes: { start: { start: true }, shut: { state: 'closed' }, open: { state: 'open' } },
 *   edges: [{ from: 'start', to: 'shut' }, { from: 'shut', to: 'open', label: 'push' }, { from: 'open', to: 'shut', label: 'pull' }],
 *   wide: ['start shut open'],
 * }));
 */
export const uml = (spec: UmlSpec, o: UmlOpts = {}) => new Uml(spec, o);
