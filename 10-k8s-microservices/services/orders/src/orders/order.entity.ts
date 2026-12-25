import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn()
  id: number;

  // only the id: the user itself belongs to the users service
  @Column()
  userId: number;

  @Column()
  item: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
