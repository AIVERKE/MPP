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
import { Operacion } from '../../flujo/entities/operacion.entity';

@Index('IDX_Requisitos_id_operacion', ['id_operacion'])
@Entity('Requisitos')
export class Requisitos {
  @PrimaryGeneratedColumn()
  id_requisitos: number;

  @Column({ name: 'id_operacion' })
  id_operacion: number;

  @Column({ type: 'text', nullable: true })
  descripcion: string;

  @Column({ nullable: true })
  tipo_entrada: string;

  /** Posición del requisito dentro de la celda de su fila (0, 1, 2…). */
  @Column({ type: 'int', default: 0 })
  orden: number;

  @ManyToOne(() => Operacion)
  @JoinColumn({ name: 'id_operacion' })
  operacion: Operacion;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamp', nullable: true })
  deletedAt: Date;
}
