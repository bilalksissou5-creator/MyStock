// @ts-nocheck
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push";

// ============================================
// MyStock - Push Notification Service
// إرسال الإشعارات إلى أجهزة أعضاء المنظمة فقط
// ============================================

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;

const adminDb = createClient(
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

// ============================================
// إعداد VAPID
// ============================================

webpush.setVapidDetails(
  SUPABASE_URL,
  VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY
);

// ============================================
// استقبال الطلبات
// ============================================

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    // ========================================
    // 1. التحقق من هوية المستخدم
    // ========================================

    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const accessToken = authHeader.substring(7);

    const userDb = createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      {
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await userDb.auth.getUser(accessToken);

    if (authError || !user) {
      return jsonResponse({ error: "Invalid session" }, 401);
    }

    // ========================================
    // 2. التحقق من منظمة المستخدم
    // ========================================

    const { data: sender, error: senderError } = await adminDb
      .from("profiles")
      .select("id, organization_id, removed_at")
      .eq("id", user.id)
      .maybeSingle();

    if (
      senderError ||
      !sender ||
      !sender.organization_id ||
      sender.removed_at !== null
    ) {
      return jsonResponse({ error: "User is not active" }, 403);
    }

    const organizationId = sender.organization_id;

    // ========================================
    // 3. استقبال معرفات الإشعارات
    // ========================================

    const body = await req.json();

    const notificationIds = Array.isArray(body.notification_ids)
      ? [...new Set(body.notification_ids.filter(
          (id: unknown) =>
            typeof id === "string" &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        ))].slice(0, 100)
      : [];

    if (notificationIds.length === 0) {
      return jsonResponse({
        success: true,
        message: "No notifications to send",
        sent: 0,
      });
    }

    // ========================================
    // 4. جلب إشعارات المنظمة فقط
    // ========================================

    const { data: notifications, error: notificationsError } =
      await adminDb
        .from("notifications")
        .select(`
          id,
          user_id,
          organization_id,
          title,
          message,
          link,
          image_url
        `)
        .in("id", notificationIds)
        .eq("organization_id", organizationId)
        .not("user_id", "is", null);

    if (notificationsError) {
      throw notificationsError;
    }

    if (!notifications || notifications.length === 0) {
      return jsonResponse({
        success: true,
        sent: 0,
        message: "No valid notifications",
      });
    }

    // ========================================
    // 5. التحقق من المستلمين النشطين
    // ========================================

    // ✅ إضافة : any لإصلاح خطأ TypeScript
    const recipientIds = [
      ...new Set(notifications.map((n: any) => n.user_id)),
    ];

    const { data: members, error: membersError } = await adminDb
      .from("profiles")
      .select("id, organization_id, removed_at")
      .in("id", recipientIds)
      .eq("organization_id", organizationId)
      .is("removed_at", null);

    if (membersError) {
      throw membersError;
    }

    // ✅ إضافة : any لإصلاح خطأ TypeScript
    const activeMemberIds = new Set(
      (members || []).map((m: any) => m.id)
    );

    // ========================================
    // 6. جلب أجهزة أعضاء المنظمة فقط
    // ========================================

    const { data: devices, error: devicesError } = await adminDb
      .from("push_subscriptions")
      .select(`
        id,
        user_id,
        organization_id,
        endpoint,
        p256dh,
        auth,
        expiration_time
      `)
      .eq("organization_id", organizationId)
      .in("user_id", [...activeMemberIds]);

    if (devicesError) {
      throw devicesError;
    }

    if (!devices || devices.length === 0) {
      return jsonResponse({
        success: true,
        sent: 0,
        message: "No registered devices",
      });
    }

    // ========================================
    // 7. إرسال الإشعارات
    // ========================================

    let sent = 0;
    let failed = 0;
    let removed = 0;

    for (const notification of notifications) {
      if (!activeMemberIds.has(notification.user_id)) {
        continue;
      }

      // ✅ إضافة : any لإصلاح خطأ TypeScript
      const userDevices = devices.filter(
        (device: any) =>
          device.user_id === notification.user_id &&
          device.organization_id === organizationId
      );

      for (const device of userDevices) {
        const subscription = {
          endpoint: device.endpoint,
          expirationTime: device.expiration_time,
          keys: {
            p256dh: device.p256dh,
            auth: device.auth,
          },
        };

        const payload = {
          title: notification.title || "MyStock",
          body: notification.message || "",
          image_url: notification.image_url || null,
          url: notification.link || "/",
          notification_id: notification.id,
        };

        try {
          await webpush.sendNotification(
            subscription,
            JSON.stringify(payload)
          );

          sent++;
        } catch (error) {
          failed++;

          const statusCode = (error as { statusCode?: number })
            .statusCode;

          // حذف الأجهزة التي انتهى اشتراكها
          if (statusCode === 404 || statusCode === 410) {
            const { error: deleteError } = await adminDb
              .from("push_subscriptions")
              .delete()
              .eq("id", device.id)
              .eq("organization_id", organizationId);

            if (!deleteError) {
              removed++;
            }
          } else {
            console.error(
              "Push delivery error:",
              statusCode || error
            );
          }
        }
      }
    }

    // ========================================
    // 8. النتيجة
    // ========================================

    return jsonResponse({
      success: true,
      sent,
      failed,
      removed_expired_devices: removed,
    });

  } catch (error) {
    console.error("send-push error:", error);

    return jsonResponse({
      success: false,
      error: "Failed to send push notifications",
    }, 500);
  }
});