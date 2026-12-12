import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { localizeMany } from "../../common/utils/localize";
import { TranslationsService } from "../translations/translations.service";

type LeadershipMemberDto = {
  section?: string;
  is_lead?: boolean;
  name?: string;
  title?: string;
  description?: string;
  responsibilities?: string[];
  image_url?: string;
  linkedin_url?: string;
  sort_order?: number;
  is_visible?: boolean;
};

@Injectable()
export class LeadershipService {
  constructor(
    private prisma: PrismaService,
    private translationsService: TranslationsService,
  ) {}

  async getPublic(lang?: string) {
    const rows = await this.prisma.leadershipMember.findMany({
      where: { is_visible: true },
      orderBy: [{ section: "asc" }, { is_lead: "desc" }, { sort_order: "asc" }],
    });
    return localizeMany(rows, lang, ["title", "description", "responsibilities"]);
  }

  getAll() {
    return this.prisma.leadershipMember.findMany({
      orderBy: [{ section: "asc" }, { is_lead: "desc" }, { sort_order: "asc" }],
    });
  }

  async create(dto: LeadershipMemberDto) {
    const created = await this.prisma.leadershipMember.create({
      data: { ...dto, responsibilities: dto.responsibilities ?? [] } as any,
    });
    this.translationsService.translateToAllEnabledLocales("leadership_member", created);
    return created;
  }

  async update(id: string, dto: LeadershipMemberDto) {
    const updated = await this.prisma.leadershipMember.update({ where: { id }, data: dto as any });
    if (dto.title !== undefined || dto.description !== undefined || dto.responsibilities !== undefined) {
      this.translationsService.translateToAllEnabledLocales("leadership_member", updated);
    }
    return updated;
  }

  remove(id: string) {
    return this.prisma.leadershipMember.delete({ where: { id } });
  }
}
