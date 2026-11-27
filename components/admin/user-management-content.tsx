"use client";

import { Fragment, useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { CATALOG } from "@/data/catalog";
import { CUSTOMER_ORDERS_STORAGE_KEY, type CustomerOrder } from "@/lib/api";
import { ACCOUNT_STORAGE_KEY, deleteRegisteredUser } from "@/lib/local-auth";
import { readJSON, writeJSON } from "@/lib/storage";
import { recordAudit } from "@/lib/audit-log";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRoot,
  TableRow,
} from "@/components/admin/tailgrids/core/table";

type ManagedUser = {
  name: string;
  email: string;
  ticket: number;
  shirt: number;
  token: number;
  orders: CustomerOrder[];
};

type StoredAccount = { username: string; email: string; role: string };
const DELETED_USERS_KEY = "admin-users-deleted-emails";

function orderItemCounts(order: CustomerOrder) {
  if (order.items) {
    return order.items.reduce((counts, item) => {
      counts[item.type] += item.qty;
      return counts;
    }, { ticket: 0, merch: 0 });
  }

  return order.tier.split(" · ").reduce((counts, part) => {
    const product = CATALOG.find((candidate) => part.includes(candidate.name));
    const qty = Number(part.match(/×\\s*(\\d+)/)?.[1] ?? 0);
    if (product?.type === "ticket") counts.ticket += qty;
    if (product?.type === "merch") counts.merch += qty;
    return counts;
  }, { ticket: order.tickets?.length ?? 0, merch: 0 });
}

export default function UserManagementContent() {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [search, setSearch] = useState("");
  const [expandedUsers, setExpandedUsers] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const refreshUsers = () => {
      const accounts = readJSON<StoredAccount[]>(ACCOUNT_STORAGE_KEY, []).filter((account) => account.role === "user");
      const customerOrders = readJSON<CustomerOrder[]>(CUSTOMER_ORDERS_STORAGE_KEY, []);
      const attendees = readJSON<Array<{ name: string; email?: string; ownerEmail?: string; tokens?: number }>>("admin-event-attendees", []);
      const deletedEmails = new Set(readJSON<string[]>(DELETED_USERS_KEY, []).map((email) => email.toLowerCase()));
      const usersByEmail = new Map<string, ManagedUser>();

      accounts.forEach((account) => {
        const email = account.email.toLowerCase();
        usersByEmail.set(email, { name: account.username, email: account.email, ticket: 0, shirt: 0, token: 0, orders: [] });
      });

      const latestOrderApplied = new Set<string>();
      customerOrders.forEach((order) => {
        const email = (order.ownerEmail || order.tickets?.find((ticket) => ticket.email)?.email || "").toLowerCase();
        if (!email) return;
        const user = usersByEmail.get(email) ?? {
          name: order.buyerName || order.tickets?.[0]?.name || email,
          email,
          ticket: 0,
          shirt: 0,
          token: 0,
          orders: [],
        };
        const counts = orderItemCounts(order);
        user.orders.push(order);
        user.ticket += counts.ticket;
        user.shirt += counts.merch;
        if (!latestOrderApplied.has(email)) {
          user.name = order.tickets?.find((ticket) => ticket.name)?.name || order.buyerName || user.name;
          latestOrderApplied.add(email);
        }
        usersByEmail.set(email, user);
      });

      attendees.forEach((attendee) => {
        const email = (attendee.ownerEmail || attendee.email || "").toLowerCase();
        const user = usersByEmail.get(email);
        if (user) user.token += Number(attendee.tokens ?? 0);
      });

      setUsers([...usersByEmail.values()].filter((user) => !deletedEmails.has(user.email.toLowerCase())));
    };
    refreshUsers();
    window.addEventListener("storage", refreshUsers);
    window.addEventListener("ticket:orders-updated", refreshUsers);
    window.addEventListener("ticket:auth-changed", refreshUsers);
    return () => {
      window.removeEventListener("storage", refreshUsers);
      window.removeEventListener("ticket:orders-updated", refreshUsers);
      window.removeEventListener("ticket:auth-changed", refreshUsers);
    };
  }, []);

  const filteredUsers = users.filter((user) => {
    const searchText = search.trim().toLowerCase();
    const matchesSearch =
      !searchText ||
      user.name.toLowerCase().includes(searchText) ||
      user.email.toLowerCase().includes(searchText);

    return matchesSearch;
  });

  const exportCsv = () => {
    const rows = [
      ["ชื่อ-นามสกุล", "อีเมล", "บัตร", "เสื้อ", "Token"],
      ...filteredUsers.map((user) => [user.name, user.email, user.ticket, user.shirt, user.token]),
    ];
    const csv = "\uFEFF" + rows
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `users-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteUser = (email: string, name: string) => {
    if (!window.confirm(`ต้องการลบผู้ใช้ ${name} ใช่หรือไม่?`)) return;

    deleteRegisteredUser(email);
    const deletedEmails = readJSON<string[]>(DELETED_USERS_KEY, []);
    writeJSON(DELETED_USERS_KEY, [...new Set([...deletedEmails, email.toLowerCase()])]);
    setUsers((previous) => previous.filter((user) => user.email !== email));
    recordAudit("ลบผู้ใช้", `${name} (${email})`);
  };

  return (
    <main className="min-h-svh min-w-0 flex-1 overflow-y-auto bg-[#0a1628] p-3 text-white sm:p-5 lg:p-6">
      <div className="w-full">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">จัดการ User</h1>
            <p className="mt-2 text-sm text-[#8fa6c2]">รายชื่อผู้ลงทะเบียนทั้งหมด</p>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-2 rounded-xl bg-[#49a5fb] px-4 py-2.5 text-sm font-semibold text-[#071426] shadow-lg shadow-sky-950/30 transition hover:-translate-y-0.5 hover:bg-[#72b8ff]"
          >
            Export CSV ({filteredUsers.length})
          </button>
        </div>

        <section className="mb-4 flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#244466] bg-[#10233d]/80 p-4 shadow-xl shadow-black/10">
          <label className="w-full max-w-xl text-sm font-medium text-[#d6e0ed]">
            ค้นหา
            <input
              type="text"
              placeholder="ชื่อ นามสกุล หรืออีเมล"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="mt-2 w-full rounded-xl border border-[#355779] bg-[#09182b] px-4 py-3 text-sm text-white outline-none transition placeholder:text-[#7188a5] focus:border-[#49a5fb] focus:ring-2 focus:ring-[#49a5fb]/20"
            />
          </label>
          <p className="text-sm text-[#8fa6c2]">แสดง <span className="font-semibold text-white">{filteredUsers.length}</span> จาก {users.length} บัญชี</p>
        </section>

        <section className="overflow-hidden rounded-2xl border border-[#29496b] bg-[#10233d]/90 p-2 shadow-2xl shadow-black/20 sm:p-4">
          <div className="overflow-x-auto">
            <TableRoot className="w-full min-w-190 border-[#244466] text-left text-sm">
              <TableHeader className="bg-[#0b1b30]">
                <TableRow className="border-b border-[#29496b] text-xs uppercase tracking-wide text-[#8fa6c2]">
                  <TableHead className="px-2 pb-3 font-normal">ชื่อ-นามสกุล</TableHead>
                  <TableHead className="px-2 pb-3 font-normal">อีเมล</TableHead>
                  <TableHead className="px-2 pb-3 font-normal">บัตร</TableHead>
                  <TableHead className="px-2 pb-3 font-normal">เสื้อ</TableHead>
                  <TableHead className="px-2 pb-3 font-normal">Token</TableHead>
                  <TableHead className="px-2 pb-3 text-right font-normal"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredUsers.map((user) => (
                  <Fragment key={user.email}>
                  <TableRow
                    key={user.email}
                    className="border-b border-[#244466] transition-colors hover:bg-[#17314f]/60 last:border-b-0"
                  >
                    <TableCell className="px-2 py-4 font-medium text-[#d6e0ed]">{user.name}</TableCell>
                    <TableCell className="px-2 py-4 text-[#9db0c7]">{user.email}</TableCell>
                    <TableCell className="px-2 py-4"><span className="rounded-full bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-200">{user.ticket}</span></TableCell>
                    <TableCell className="px-2 py-4"><span className="rounded-full bg-violet-400/10 px-2.5 py-1 text-xs font-semibold text-violet-200">{user.shirt}</span></TableCell>
                    <TableCell className="px-2 py-4 font-semibold text-emerald-200">{user.token.toLocaleString("th-TH")}</TableCell>
                    <TableCell className="px-2 py-3 text-right">
                      <button type="button" aria-expanded={expandedUsers.has(user.email)} onClick={() => setExpandedUsers((previous) => { const next = new Set(previous); if (next.has(user.email)) next.delete(user.email); else next.add(user.email); return next; })} className="mr-2 rounded-lg border border-[#355779] bg-[#10233d] px-3 py-2 text-xs font-medium text-[#9fcfff] transition hover:border-[#49a5fb] hover:bg-[#19395e]">{expandedUsers.has(user.email) ? "ซ่อนรายละเอียด" : "รายละเอียด"}</button>
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(user.email, user.name)}
                        className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500 hover:text-white"
                      >
                        ลบ
                      </button>
                    </TableCell>
                  </TableRow>
                  {expandedUsers.has(user.email) && <TableRow key={`${user.email}-details`} className="border-b border-[#244466]">
                    <TableCell colSpan={6} className="px-3 pb-4 pt-0">
                      <div className="rounded-xl border border-[#29496b] bg-[#0b1b30] p-4 sm:p-5">
                        <p className="text-sm text-[#9fcfff]">รายละเอียดบัตร เสื้อ และ QR ที่สร้าง ({user.orders.length} คำสั่งซื้อ)</p>
                        {user.orders.length === 0 ? <p className="mt-3 text-sm text-[#8fa6c2]">ไม่พบรายละเอียดคำสั่งซื้อ</p> : user.orders.map((order) => (
                          <div key={order.id} className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-[#355779] bg-gradient-to-br from-[#142b47] to-[#10233d] p-4 shadow-lg shadow-black/10 sm:grid-cols-[minmax(0,1fr)_auto]">
                            <p className="flex items-center justify-between border-b border-[#355779] pb-3 text-sm font-semibold text-white sm:col-span-2">คำสั่งซื้อ {order.id} · {order.status}</p>
                            <div className="flex flex-wrap content-start gap-2 text-sm text-[#c9d8ea] sm:col-start-1 sm:row-start-2">
                              {(order.items ?? []).map((item, index) => <span key={`${item.id}-${index}`} className="inline-flex items-center gap-2 rounded-lg border border-[#355779] bg-[#0b1b30] px-3 py-2"><span className="text-xs text-[#8fa6c2]">{item.type === "ticket" ? "บัตร" : "เสื้อไซส์"}</span><span className="font-semibold text-white">{item.type === "ticket" ? item.name.replace(/^บัตร\s*/i, "") : item.option || "ไม่ระบุ"}</span></span>)}
                              {(!order.items || order.items.length === 0) && <p>{order.tier}</p>}
                            </div>
                            {order.tickets?.length ? <div className="flex flex-wrap items-start gap-3 sm:col-start-2 sm:row-start-2">{order.tickets.map((ticket) => <div key={ticket.code} className="rounded-xl border border-white/80 bg-white p-2 text-center text-[#10233d] shadow-md"><QRCodeCanvas value={ticket.code} size={88} /><p className="mt-1 text-xs font-semibold">{ticket.code}</p></div>)}</div> : <p className="mt-3 text-sm text-[#8fa6c2]">ไม่พบ QR Code ของบัตรในคำสั่งซื้อนี้</p>}
                          </div>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>}
                  </Fragment>
                ))}
                {filteredUsers.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="px-2 py-8 text-center text-[#8fa6c2]"
                    >
                      ไม่พบข้อมูลผู้ใช้งาน
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </TableRoot>
          </div>
        </section>
      </div>
    </main>
  );
}
