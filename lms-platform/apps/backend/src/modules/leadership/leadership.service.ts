import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { localizeMany } from "../../common/utils/localize";
import { TranslationsService } from "../translations/translations.service";

type LeadershipMemberDto = {
  section?: string;
  is_lead?: boolean;
  name?: string;
  hide_name_publicly?: boolean;
  title?: string;
  description?: string;
  responsibilities?: string[];
  bio?: string;
  expertise_areas?: string[];
  image_url?: string;
  linkedin_url?: string;
  website_url?: string;
  email?: string;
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
    // hide_name_publicly keeps the real name in the database (and in every
    // admin-only response below) while blanking it only in what the public
    // marketing site receives — distinct from is_visible, which hides the
    // whole row instead of just the name.
    const publicRows = rows.map((row) => (row.hide_name_publicly ? { ...row, name: "" } : row));
    return localizeMany(publicRows, lang, ["title", "description", "responsibilities", "bio", "expertise_areas"]);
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
