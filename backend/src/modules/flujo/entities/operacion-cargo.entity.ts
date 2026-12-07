import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';
import { Operacion } from './operacion.entity';
import { Cargo } from '../../estructura-organizacional/entities/cargo.entity';
import { Unidad } from '../../estructura-organizacional/entities/unidad.entity';

@Index('IDX_operacion_cargo_id_operacion', ['id_operacion'])
@Entity('operacion_cargo')
export class OperacionCargo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'id_operacion' })
  id_operacion: number;

  @Column({ name: 'id_cargo' })
  id_cargo: number;

  @Column({ name: 'id_unidad', type: 'integer', nullable: true })
  id_unidad?: number | null;

  @Column({ nullable: true })
  tipo_participacion: string;

  @ManyToOne(() => Operacion)
  @JoinColumn({ name: 'id_operacion' })
  operacion: Operacion;

  @ManyToOne(() => Cargo)
  @JoinColumn({ name: 'id_cargo' })
  cargo: Cargo;

  @ManyToOne(() => Unidad, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'id_unidad' })
  unidad?: Unidad;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamp', nullable: true })
  deletedAt: Date;
}
