import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

type IncidentDto = {
  title?: string;
  severity?: string;
  is_tabletop_exercise?: boolean;
  is_public?: boolean;
  public_summary?: string;
  internal_description?: string;
  internal_root_cause?: string;
  internal_remediation?: string;
  detected_at?: string;
  resolved_at?: string | null;
};

@Injectable()
export class StatusService {
  constructor(private prisma: PrismaService) {}

  // ── Public status page ──────────────────────────────────────────────────
  async getPublic() {
    const [components, incidents] = await Promise.all([
      this.prisma.systemComponent.findMany({ orderBy: { sort_order: "asc" } }),
      this.prisma.incidentLogEntry.findMany({
        where: { is_public: true },
        orderBy: { detected_at: "desc" },
        take: 20,
        select: { id: true, title: true, severity: true, public_summary: true, detected_at: true, resolved_at: true },
      }),
    ]);
    return { components, incidents };
  }

  // ── Admin: system components ────────────────────────────────────────────
  getAllComponents() {
    return this.prisma.systemComponent.findMany({ orderBy: { sort_order: "asc" } });
  }

  createComponent(dto: { name: string; status?: string; sort_order?: number }) {
    return this.prisma.systemComponent.create({ data: dto as any });
  }

  updateComponent(id: string, dto: { name?: string; status?: string; sort_order?: number }) {
    return this.prisma.systemComponent.update({ where: { id }, data: dto });
  }

  removeComponent(id: string) {
    return this.prisma.systemComponent.delete({ where: { id } });
  }

  // ── Admin: incident log ──────────────────────────────────────────────────
  getAllIncidents() {
    return this.prisma.incidentLogEntry.findMany({ orderBy: { detected_at: "desc" } });
  }

  createIncident(userId: string, dto: IncidentDto) {
    return this.prisma.incidentLogEntry.create({
      data: {
        title: dto.title ?? "",
        severity: dto.severity ?? "low",
        is_tabletop_exercise: dto.is_tabletop_exercise ?? false,
        is_public: dto.is_public ?? false,
        public_summary: dto.public_summary ?? "",
        internal_description: dto.internal_description ?? "",
        internal_root_cause: dto.internal_root_cause ?? "",
        internal_remediation: dto.internal_remediation ?? "",
        detected_at: dto.detected_at ? new Date(dto.detected_at) : new Date(),
        resolved_at: dto.resolved_at ? new Date(dto.resolved_at) : null,
        created_by_user_id: userId,
      },
    });
  }

  updateIncident(id: string, dto: IncidentDto) {
    const { detected_at, resolved_at, ...rest } = dto;
    return this.prisma.incidentLogEntry.update({
      where: { id },
      data: {
        ...rest,
        ...(detected_at !== undefined ? { detected_at: new Date(detected_at) } : {}),
        ...(resolved_at !== undefined ? { resolved_at: resolved_at ? new Date(resolved_at) : null } : {}),
      },
    });
  }

  removeIncident(id: string) {
    return this.prisma.incidentLogEntry.delete({ where: { id } });
  }
}
