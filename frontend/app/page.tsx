import HomeClient from "./HomeClient";

interface HomeProps {
  searchParams: Promise<{ error?: string }>;
}

export default async function Home(props: HomeProps) {
  let searchParams: { error?: string } = {};
  try {
    searchParams = (await props?.searchParams) || {};
  } catch {}

  const schoolName = "SRT UNIVERSAL SCHOOL";
  const schoolLogo = "/logo/srt-logo.svg";

  // Home animation plays cleanly on every open and logout
  return (
    <HomeClient
      schoolName={schoolName}
      schoolLogo={schoolLogo}
      initialError={searchParams.error}
      authenticatedRole={null}
    />
  );
}
