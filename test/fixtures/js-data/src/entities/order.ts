import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, BaseEntity } from 'typeorm';
import { Customer } from './customer';
@Entity('orders')
export class Order extends BaseEntity {
  @PrimaryGeneratedColumn() id!: number;
  @Column() total!: number;
  @ManyToOne(() => Customer) customer!: Customer;
}
