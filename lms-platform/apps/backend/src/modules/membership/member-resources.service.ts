import { Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AuditLogService } from "../audit-log/audit-log.service";

@Injectable()
export class MemberResourcesService {
  constructor(private prisma: PrismaService, private auditLog: AuditLogService) {}

  // Member-facing — tier-gated: a resource with no min_plan_id is visible to
  // any active membership; one with a min_plan_id requires that specific
  // plan (or higher, if the admin configures plans in a meaningful order —
  // kept simple as an exact-or-unrestricted match rather than inventing a
  // plan hierarchy the spec never asked for).
  async listForMember(resourceType: "research" | "career", planId: string) {
    return this.prisma.memberResource.findMany({
      where: { resource_type: resourceType, is_published: true, OR: [{ min_plan_id: null }, { min_plan_id: planId }] },
      orderBy: [{ is_featured: "desc" }, { published_at: "desc" }],
    });
  }

  async adminList(resourceType?: "research" | "career") {
    return this.prisma.memberResource.findMany({
      where: resourceType ? { resource_type: resourceType } : {},
      include: { min_plan: { select: { id: true, name: true } } },
      orderBy: { created_at: "desc" },
    });
  }

  async create(dto: {
    resource_type: "research" | "career"; title: string; description?: string; category?: string;
    file_url?: string; external_url?: string; thumbnail_url?: string; is_downloadable?: boolean;
    is_featured?: boolean; is_published?: boolean; min_plan_id?: string;
  }, actorId: string) {
    if (!dto.title?.trim()) throw new BadRequestException("Title is required");
    const resource = await this.prisma.memberResource.create({
      data: { ...dto, published_at: dto.is_published ? new Date() : null },
    });
    await this.auditLog.log({ userId: actorId, action: "member_resource.created", entityType: "MemberResource", entityId: resource.id, newValue: { title: resource.title } });
    return resource;
  }

  async update(id: string, dto: Partial<{
    title: string; description: string | null; category: string | null; file_url: string | null; external_url: string | null;
    thumbnail_url: string | null; is_downloadable: boolean; is_featured: boolean; is_published: boolean; min_plan_id: string | null;
  }>, actorId: string) {
    const existing = await this.prisma.memberResource.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Resource not found");
    const justPublished = dto.is_published && !existing.is_published;
    const resource = await this.prisma.memberResource.update({
      where: { id },
      data: { ...dto, ...(justPublished ? { published_at: new Date() } : {}) },
    });
    await this.auditLog.log({ userId: actorId, action: "member_resource.updated", entityType: "MemberResource", entityId: id });
    return resource;
  }

  async delete(id: string, actorId: string) {
    await this.prisma.memberResource.delete({ where: { id } });
    await this.auditLog.log({ userId: actorId, action: "member_resource.deleted", entityType: "MemberResource", entityId: id });
    return { success: true };
  }
}
