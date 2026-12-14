import { Invoice, Refund } from './db';
export async function unpaid() { return Invoice.findAll({ where: { paid: false } }); }
export async function refund(id: number) { await Refund.create({ id }); return Invoice.update({ paid: false }, { where: { id } }); }
