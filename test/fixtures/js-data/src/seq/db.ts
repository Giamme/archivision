import { Sequelize, Model, DataTypes } from 'sequelize';
export const sequelize = new Sequelize('sqlite::memory:');
export const Invoice = sequelize.define('Invoice', { amount: DataTypes.INTEGER, paid: DataTypes.BOOLEAN });
export class Refund extends Model {}
