import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";

export default async function AdminPage() {
  const supabase = await createClient();

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    redirect("/dashboard");
  }

  const cards = [
    { title: "Checklists", description: "Edit opening, closing, weekly and bathroom checklists.", href: "/admin/ops", label: "Shift" },
    { title: "Announcements", description: "Post updates staff see on the Home page.", href: "/admin/announcements", label: "Staff" },
    { title: "Shift notes", description: "Review all staff notes and mark them resolved.", href: "/admin/shift-notes", label: "Staff" },
    { title: "Staff accounts", description: "Approve new sign-ups and set who is a manager.", href: "/admin-profiles", label: "People" },
    { title: "Stock items", description: "Units, pack sizes, sources and stock levels.", href: "/inventory", label: "Stock" },
    { title: "Order list", description: "What to buy and where, grouped by store.", href: "/stock-count?tab=order", label: "Stock" },
    { title: "Costs & profit", description: "Cost of every item, overhead, menu prices and charts.", href: "/costing", label: "Money" },
    { title: "Receipts", description: "Scan receipts and see spending by store and category.", href: "/purchases", label: "Money" },
    { title: "HST report", description: "HST paid on purchases, receipts for your accountant.", href: "/purchases/tax", label: "Money" },
    { title: "Edit recipes", description: "Kitchen recipes and prep batches.", href: "/recipes", label: "Kitchen" },
    { title: "Edit drinks", description: "Bar drinks, sizes, steps and photos.", href: "/bar/manage", label: "Bar" },
    { title: "Waste report", description: "What was thrown out, why, and what it cost.", href: "/waste-dashboard", label: "Stock" },
  ];

  return (
    <main className="min-h-screen bg-[#f7f1e8] p-4 md:p-8 text-[#2a1a1a]">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 rounded-3xl bg-[#620b0b] p-8 text-white shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="mb-2 text-sm uppercase tracking-[0.2em] text-white/80">
                Rommana Ops
              </p>
              <h1 className="text-3xl font-semibold">Admin</h1>
              <p className="mt-2 text-sm text-white/80">
                Manage operations, staff tools, reporting, and admin-only pages.
              </p>
            </div>

            <Link
              href="/dashboard"
              className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#620b0b]"
            >
              Dashboard
            </Link>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="rounded-3xl border border-[#e7ddd1] bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
            >
              <p className="text-sm uppercase tracking-[0.2em] text-[#620b0b]">
                {card.label}
              </p>
              <h2 className="mt-3 text-xl font-semibold text-[#2a1a1a]">
                {card.title}
              </h2>
              <p className="mt-2 text-sm text-[#6b5a52]">
                {card.description}
              </p>
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}