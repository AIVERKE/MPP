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

/**
 * Documento, registro o disposición resultante (salida) de una operación.
 * Una fila de la matriz puede tener varios, en orden.
 */
@Index('IDX_DocumentoSalida_id_operacion', ['id_operacion'])
@Entity('DocumentoSalida')
export class DocumentoSalida {
  @PrimaryGeneratedColumn()
  id_documento_salida: number;

  @Column({ name: 'id_operacion' })
  id_operacion: number;

  @Column({ type: 'text' })
  descripcion: string;

  /** Posición del documento dentro de la celda de su fila (0, 1, 2…). */
  @Column({ type: 'int', default: 0 })
  orden: number;

  @ManyToOne(() => Operacion, (operacion) => operacion.documentosSalida)
  @JoinColumn({ name: 'id_operacion' })
  operacion: Operacion;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamp', nullable: true })
  deletedAt: Date;
}
