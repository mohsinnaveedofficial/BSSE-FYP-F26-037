import {
  Controller,
  Get,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { ORDERS, getOrderWithUser } from './orders.data';

// ─── Deliberate bug toggle ────────────────────────────────────────────────────
// Toggle via env:  BUG_ENABLED=true
// Toggle via code: change the line below to `const BUG_ENABLED = true;`
const BUG_ENABLED = process.env.BUG_ENABLED === 'true';
// ─────────────────────────────────────────────────────────────────────────────

@Controller('orders')
export class OrdersController {
  @Get()
  list() {
    return { data: ORDERS, total: ORDERS.length };
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const order = getOrderWithUser(id);
    if (!order) throw new NotFoundException(`Order ${id} not found`);

    if (BUG_ENABLED) {
      // Realistic null-property access — metadata is null for orders o2 and o4.
      // This crashes with "Cannot read properties of null (reading 'notes')"
      // for those order IDs, producing realistic 500 errors with stack traces.
      const notes = (order.metadata as { notes: string }).notes;
      return { ...order, notes };
    }

    return order;
  }

  @Get(':id/items')
  listItems(@Param('id') id: string) {
    const order = ORDERS.find((o) => o.id === id);
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    return { data: order.items, total: order.items.length };
  }
}

// OrdersController routes: GET /orders, GET /orders/:id, GET /orders/:id/items
// End of OrdersController
