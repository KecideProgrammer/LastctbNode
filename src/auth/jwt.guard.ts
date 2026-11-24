import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private jwt: JwtService) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const raw: string | undefined = req.headers.authorization;
    if (!raw?.startsWith('Bearer ')) throw new UnauthorizedException();
    try {
      const p = this.jwt.verify(raw.slice(7));
      req.user = { id: p.sub, username: p.username };
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
