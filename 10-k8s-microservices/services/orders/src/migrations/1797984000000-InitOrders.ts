import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitOrders1797984000000 implements MigrationInterface {
  name = 'InitOrders1797984000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "orders" ("id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "item" character varying NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now())`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "orders"`);
  }
}
