import { Repository, DataSource, EntityManager } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { Order } from './entities/order';
import { Customer } from './entities/customer';
export class OrderService {
  constructor(@InjectRepository(Order) private orders: Repository<Order>, private customers: Repository<Customer>) {}
  list() { return this.orders.find(); }
  place(o: Order) { return this.orders.save(o); }
  who(id: number) { return this.customers.findOneBy({ id }); }
}
export function viaDataSource(ds: DataSource) { const repo = ds.getRepository(Customer); return repo.count(); }
export function viaManager(m: EntityManager) { return m.delete(Order, { id: 1 }); }
export function activeRecord() { return Order.findBy({ total: 1 }); }
