import { db } from '@/lib/db';
import { serviceTickets, maintenanceTasks, devices, users } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { createNotification } from './create';
import { resolveNotificationLocale } from './locale';

const TRIGGER_STATUS_AR: Record<string, string> = {
  new: 'جديدة',
  acknowledged: 'مستلمة',
  in_triage: 'قيد الفرز',
  assigned: 'مسندة لمهندس',
  in_progress: 'قيد التنفيذ',
  waiting_requester: 'بانتظار رد المبلغ',
  waiting_parts_vendor: 'بانتظار قطع الغيار',
  resolved: 'تم الحل',
  closed: 'مغلقة',
  cancelled: 'ملغاة',
  reopened: 'أُعيد فتحها',
  operational: 'يعمل بكفاءة',
  operational_with_limitations: 'يعمل بقيود محدودة',
  under_repair: 'قيد الإصلاح',
  under_maintenance: 'تحت الصيانة',
  waiting_for_parts: 'بانتظار قطع الغيار',
  awaiting_release: 'بانتظار الإفراج (QA)',
  out_of_service: 'خارج الخدمة',
  standby: 'احتياطي',
  decommissioned: 'مكهّن',
};

/**
 * Trigger notification when a ticket is assigned to an engineer.
 */
export async function notifyTicketAssigned(ticketId: string, engineerUserId: string) {
  const ticket = await db.query.serviceTickets.findFirst({
    where: eq(serviceTickets.id, ticketId),
    with: { device: { columns: { name: true } } },
  });
  if (!ticket) return;
  const isAr = (await resolveNotificationLocale(ticket.organizationId)) === 'ar';

  await createNotification({
    organizationId: ticket.organizationId,
    recipientUserId: engineerUserId,
    notificationType: 'ticket_assigned',
    title: isAr
      ? `تم إسناد التذكرة ${ticket.ticketNumber} إليك`
      : `Ticket ${ticket.ticketNumber} assigned to you`,
    body: `${ticket.title}${ticket.device ? ` — ${ticket.device.name}` : ''}`,
    relatedEntityType: 'ticket',
    relatedEntityId: ticketId,
    actionUrl: `/tickets/${ticketId}`,
  });
}

/**
 * Trigger notification when a ticket status changes (notify reporter).
 */
export async function notifyTicketStatusChanged(ticketId: string, newStatus: string) {
  const ticket = await db.query.serviceTickets.findFirst({
    where: eq(serviceTickets.id, ticketId),
  });
  if (!ticket || !ticket.reportedByUserId) return;
  const isAr = (await resolveNotificationLocale(ticket.organizationId)) === 'ar';

  const statusLabel = isAr
    ? (TRIGGER_STATUS_AR[newStatus] || newStatus.replace(/_/g, ' '))
    : newStatus.replace(/_/g, ' ');

  await createNotification({
    organizationId: ticket.organizationId,
    recipientUserId: ticket.reportedByUserId,
    notificationType: 'ticket_updated',
    title: isAr
      ? `تحديث التذكرة ${ticket.ticketNumber}: ${statusLabel}`
      : `Ticket ${ticket.ticketNumber} is now ${statusLabel}`,
    body: ticket.title,
    relatedEntityType: 'ticket',
    relatedEntityId: ticketId,
    actionUrl: `/tickets/${ticketId}`,
  });
}

/**
 * Trigger notification when a comment is added to a ticket.
 */
export async function notifyTicketComment(ticketId: string, commenterId: string) {
  const ticket = await db.query.serviceTickets.findFirst({
    where: eq(serviceTickets.id, ticketId),
  });
  if (!ticket) return;

  const commenter = await db.query.users.findFirst({
    where: eq(users.id, commenterId),
    columns: { fullName: true },
  });

  const isAr = (await resolveNotificationLocale(ticket.organizationId)) === 'ar';
  const commenterName = commenter?.fullName || (isAr ? 'مستخدم' : 'Someone');

  // Notify reporter if commenter is not the reporter
  if (ticket.reportedByUserId && ticket.reportedByUserId !== commenterId) {
    await createNotification({
      organizationId: ticket.organizationId,
      recipientUserId: ticket.reportedByUserId,
      notificationType: 'ticket_comment',
      title: isAr
        ? `تعليق جديد على التذكرة ${ticket.ticketNumber}`
        : `New comment on ${ticket.ticketNumber}`,
      body: isAr
        ? `أضاف ${commenterName} تعليقاً على تذكرتك`
        : `${commenterName} commented on your ticket`,
      relatedEntityType: 'ticket',
      relatedEntityId: ticketId,
      actionUrl: `/tickets/${ticketId}`,
    });
  }

  // Notify assigned engineer if commenter is not the engineer
  if (ticket.assignedEngineerUserId && ticket.assignedEngineerUserId !== commenterId) {
    await createNotification({
      organizationId: ticket.organizationId,
      recipientUserId: ticket.assignedEngineerUserId,
      notificationType: 'ticket_comment',
      title: isAr
        ? `تعليق جديد على التذكرة ${ticket.ticketNumber}`
        : `New comment on ${ticket.ticketNumber}`,
      body: isAr
        ? `أضاف ${commenterName} تعليقاً على التذكرة`
        : `${commenterName} commented on the ticket`,
      relatedEntityType: 'ticket',
      relatedEntityId: ticketId,
      actionUrl: `/tickets/${ticketId}`,
    });
  }
}

/**
 * Trigger notification when a maintenance task needs review.
 */
export async function notifyTaskReviewRequired(taskId: string, reviewerUserId: string) {
  const task = await db.query.maintenanceTasks.findFirst({
    where: eq(maintenanceTasks.id, taskId),
    with: { device: { columns: { name: true } } },
  });
  if (!task) return;
  const isAr = (await resolveNotificationLocale(task.organizationId)) === 'ar';

  await createNotification({
    organizationId: task.organizationId,
    recipientUserId: reviewerUserId,
    notificationType: 'task_review_required',
    title: isAr
      ? `المهمة ${task.taskNumber} بانتظار المراجعة`
      : `Task ${task.taskNumber} needs review`,
    body: `${task.title}${task.device ? ` — ${task.device.name}` : ''}`,
    relatedEntityType: 'task',
    relatedEntityId: taskId,
    actionUrl: `/maintenance/tasks/${taskId}`,
  });
}

/**
 * Trigger notification when a PM task is due soon.
 */
export async function notifyPMDueSoon(taskId: string, engineerUserId: string) {
  const task = await db.query.maintenanceTasks.findFirst({
    where: eq(maintenanceTasks.id, taskId),
    with: { device: { columns: { name: true } } },
  });
  if (!task) return;
  const isAr = (await resolveNotificationLocale(task.organizationId)) === 'ar';

  await createNotification({
    organizationId: task.organizationId,
    recipientUserId: engineerUserId,
    notificationType: 'pm_due_soon',
    title: isAr
      ? `صيانة وقائية مستحقة قريباً: ${task.taskNumber}`
      : `PM task ${task.taskNumber} due soon`,
    body: `${task.title}${task.device ? ` — ${task.device.name}` : ''}`,
    relatedEntityType: 'task',
    relatedEntityId: taskId,
    actionUrl: `/maintenance/tasks/${taskId}`,
  });
}

/**
 * Trigger notification when a device status changes.
 */
export async function notifyDeviceStatusChanged(
  deviceId: string,
  newStatus: string,
  recipientUserIds: string[]
) {
  const device = await db.query.devices.findFirst({
    where: eq(devices.id, deviceId),
  });
  if (!device) return;
  const isAr = (await resolveNotificationLocale(device.organizationId)) === 'ar';

  const statusLabel = isAr
    ? (TRIGGER_STATUS_AR[newStatus] || newStatus.replace(/_/g, ' '))
    : newStatus.replace(/_/g, ' ');

  for (const userId of recipientUserIds) {
    await createNotification({
      organizationId: device.organizationId,
      recipientUserId: userId,
      notificationType: 'device_status_changed',
      title: isAr
        ? `تغيّرت حالة ${device.name} إلى ${statusLabel}`
        : `${device.name} is now ${statusLabel}`,
      body: isAr
        ? `تم تغيير حالة الجهاز رقم ${device.assetNumber || device.name}`
        : `Asset ${device.assetNumber || device.name} status changed`,
      relatedEntityType: 'device',
      relatedEntityId: deviceId,
      actionUrl: `/devices/${deviceId}`,
    });
  }
}

