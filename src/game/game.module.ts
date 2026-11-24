import { Module } from '@nestjs/common';
import { GameGateway } from './game.gateway';
import { TableManager } from './table-manager';

@Module({ providers: [GameGateway, TableManager] })
export class GameModule {}
