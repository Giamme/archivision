import { pgTable } from './fake';
import { Entity } from './fake';
const seen = new Set<string>();
export const notATable = pgTable('nope', {});
@Entity()
export class NotAnEntity { id = 1; }
export function forget(k: string) { seen.delete(k); return [].find(() => true); }
export function insertIt() { const m: any = {}; return m.insert(notATable); }
