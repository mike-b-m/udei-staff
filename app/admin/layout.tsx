import "@/app/admin/globals.css";
import Header from "@/app/component/header/header";
import Footer from "@/app/component/footer/fouter";
import Nav from "@/app/component/nav/nav";
import { AuthProvider } from "@/app/component/provider/AuthProvider";

export const dynamic = 'force-dynamic';

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  console.log("SUPABASE URL IS:", process.env.NEXT_PUBLIC_SUPABASE_URL);
  return (
    <>
      <Nav />
      <div className="min-h-screen bg-gray-50 md:ml-20 transition-all duration-300">
        <div className="md:hidden h-14" />
        <Header />
        <AuthProvider>
          <main className="min-h-screen">
            {children}
          </main>
        </AuthProvider>
        <Footer />
      </div>
    </>
  );
}
