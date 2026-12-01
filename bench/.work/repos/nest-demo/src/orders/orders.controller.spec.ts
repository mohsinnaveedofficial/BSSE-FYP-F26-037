import { NotFoundException } from '@nestjs/common';
import { OrdersController } from './orders.controller';

describe('OrdersController', () => {
  let controller: OrdersController;

  beforeEach(() => {
    controller = new OrdersController();
  });

  it('lists all orders', () => {
    const result = controller.list();
    expect(result.total).toBe(4);
    expect(result.data).toHaveLength(4);
  });

  it('returns order o1 with user details', () => {
    const order = controller.findOne('o1');
    expect(order.id).toBe('o1');
    expect(order.user?.id).toBe('u1');
  });

  it('throws NotFoundException for unknown order', () => {
    expect(() => controller.findOne('missing')).toThrow(NotFoundException);
  });

  it('lists items for an order', () => {
    const result = controller.listItems('o2');
    expect(result.total).toBe(2);
  });
});

// Covers list, detail, items, and 404 branches.
