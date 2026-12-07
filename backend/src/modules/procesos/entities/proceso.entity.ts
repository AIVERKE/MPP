import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToMany,
  JoinTable,
  OneToMany,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';
import { Unidad } from '../../estructura-organizacional/entities/unidad.entity';
import { CargoProceso } from './cargo-proceso.entity';

@Index('UQ_Proceso_codigo_activo', ['codigo'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Entity('Proceso')
export class Proceso {
  @PrimaryGeneratedColumn()
  id_proceso: number;

  // Único entre registros activos: ver índice UQ_*_codigo_activo.
  @Column({ nullable: true })
  codigo: string;

  @Column()
  nombre: string;

  @Column({ type: 'text', nullable: true })
  descripcion: string;

  @Column({ name: 'tipo_proceso', type: 'varchar', nullable: true })
  tipo_proceso: 'Sustantivo' | 'Apoyo' | 'Estratégico' | null;

  @ManyToMany(() => Unidad)
  @JoinTable({
    name: 'proceso_unidad',
    joinColumn: { name: 'id_proceso', referencedColumnName: 'id_proceso' },
    inverseJoinColumn: { name: 'id_unidad', referencedColumnName: 'id_unidad' },
  })
  unidades: Unidad[];

  @OneToMany(() => CargoProceso, (cargoProceso) => cargoProceso.proceso)
  cargoProcesos: CargoProceso[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamp', nullable: true })
  deletedAt: Date;
}
