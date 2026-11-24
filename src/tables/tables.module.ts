import { BadRequestException, Body, Controller, Get, Module, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtGuard } from '../auth/jwt.guard';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTableDto } from './tables.dto';

@ApiTags('tables')
@Controller('tables')
class TablesController {
  constructor(private prisma: PrismaService) {}

  @Get() list() { return this.prisma.table.findMany({ orderBy: { createdAt: 'asc' } }); }

  @ApiBearerAuth() @UseGuards(JwtGuard) @Post()
  create(@Body() dto: CreateTableDto) {
    if (dto.bigBlind <= dto.smallBlind) throw new BadRequestException('bigBlind must be > smallBlind');
    if (dto.maxBuyIn < dto.minBuyIn) throw new BadRequestException('maxBuyIn must be >= minBuyIn');
    return this.prisma.table.create({ data: dto });
  }

  @Get('history') history() {
    return this.prisma.handHistory.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
  }
}

@Module({ controllers: [TablesController] })
export class TablesModule {}
