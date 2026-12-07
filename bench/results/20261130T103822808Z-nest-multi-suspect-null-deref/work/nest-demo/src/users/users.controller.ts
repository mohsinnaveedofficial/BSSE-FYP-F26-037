import {
  Controller,
  Get,
  NotFoundException,
  Param,
} from '@nestjs/common';
import { USERS } from './users.data';

@Controller('users')
export class UsersController {
  @Get()
  list() {
    return { data: USERS, total: USERS.length };
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    const user = USERS.find((u) => u.id === id);
    if (!user) throw new NotFoundException(`User ${id} not found`);
    return user;
  }
}

// UsersController routes: GET /users, GET /users/:id
// End of UsersController

// near-miss refactor note #2
