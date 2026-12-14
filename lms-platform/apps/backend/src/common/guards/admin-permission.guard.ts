import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../../modules/prisma/prisma.service";
import { ADMIN_PERMISSION_KEY } from "../decorators/admin-permission.decorator";

// Narrows an endpoint already gated to admin/super_admin by RolesGuard down
// to only those plain admins who also hold a specific granular permission in
// AdminPermission.tabs[] — the same string-array system that already gates
// admin-app page navigation client-side, but (until now) was never actually
// enforced server-side. super_admin always bypasses, matching the existing
// client-side convention in the admin app's layout/sidebar.
@Injectable()
export class AdminPermissionGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<string[]>(ADMIN_PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? [];
    if (!required.length) return true;

    const { user } = context.switchToHttp().getRequest();
    if (!user) throw new ForbiddenException("Access denied");
    if (user.role === "super_admin") return true;

    const row = await this.prisma.adminPermission.findUnique({ where: { user_id: user.id } });
    const tabs = row?.tabs ?? [];
    if (!required.every((perm) => tabs.includes(perm))) {
      throw new ForbiddenException(`Access denied. Required permission: ${required.join(", ")}`);
    }
    return true;
  }
}
