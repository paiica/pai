import RegisterForm from "./RegisterForm";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string; redirect?: string }>;
}) {
  const params = await searchParams;
  return <RegisterForm initialRef={params.ref} redirectTo={params.redirect} />;
}
