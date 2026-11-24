import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';

const SIGNUP_BONUS = 10000;

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  async register(username: string, password: string) {
    if (await this.prisma.user.findUnique({ where: { username } })) throw new ConflictException('Username taken');
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await this.prisma.user.create({
      data: {
        username, passwordHash, balance: SIGNUP_BONUS,
        transactions: { create: { type: 'SIGNUP_BONUS', amount: SIGNUP_BONUS } },
      },
    });
    return this.token(user.id, user.username);
  }

  async login(username: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { username } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException('Bad credentials');
    return this.token(user.id, user.username);
  }

  private token(id: string, username: string) {
    return { accessToken: this.jwt.sign({ sub: id, username }) };
  }
}
