import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { CredentialsDto } from './auth.dto';
import { AuthService } from './auth.service';
import { JwtGuard } from './jwt.guard';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private prisma: PrismaService) {}

  @Post('register') register(@Body() dto: CredentialsDto) { return this.auth.register(dto.username, dto.password); }
  @Post('login') login(@Body() dto: CredentialsDto) { return this.auth.login(dto.username, dto.password); }

  @ApiBearerAuth() @UseGuards(JwtGuard) @Get('me')
  me(@Req() req: any) {
    return this.prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, username: true, balance: true, handsPlayed: true, handsWon: true },
    });
  }

  @Get('leaderboard')
  leaderboard() {
    return this.prisma.user.findMany({
      orderBy: { balance: 'desc' }, take: 20,
      select: { username: true, balance: true, handsWon: true },
    });
  }
}
