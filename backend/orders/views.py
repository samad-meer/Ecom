from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation

from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.decorators import api_view, permission_classes
from django.contrib.auth.models import User
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.db.models import Q, Sum, Count, Prefetch
from .models import Order, DeliveryStatus, OrderItem, CustomerVisit, MessageTemplate, DeliverySettings
from .serializers import (
    OrderSerializer, DeliveryStatusSerializer, DeliveryBoyOrderSerializer,
    AdminOrderSerializer, AdminOrderUpdateSerializer, AdminOrderCreateSerializer,
    CustomerVisitSerializer, RiderVisitInputSerializer, rider_card_maps,
    AdminDeliveryStatusSerializer, MessageTemplateSerializer, DeliverySettingsSerializer,
)
from core.timeframes import local_day_start, scope_to_days
from accounts.models import UserProfile
from accounts.permissions import (
    user_can_override_discount,
    user_can_print_receipt,
    user_can_share_receipt,
    user_can_view_customer_history,
)
from activities.service import log as activity_log
from activities.mixins import LoggedWritesMixin


def with_order_items(qs):
    """
    Load everything the order serializers read, in a fixed handful of queries.

    Each order item nests the full product (its category and image gallery),
    and the order names its customer and rider. Left to the serializer, every
    one of those is a separate query per row: 100 customer orders cost over 900
    queries, and the admin list paid one image query per item.
    """
    return qs.select_related(
        'user', 'user__profile',
        'assigned_delivery_boy', 'assigned_delivery_boy__user',
    ).prefetch_related(
        Prefetch(
            'items',
            queryset=OrderItem.objects.select_related(
                'product', 'product__category',
            ).prefetch_related('product__images'),
        ),
    )


def _items_summary(order, limit=6):
    """'2 × 19L Refill, 1 × Tap' — what an order was for, for the activity log."""
    lines = [
        f'{item.quantity} × {item.product.name if item.product else "Removed product"}'
        for item in order.items.select_related('product')
    ]
    more = len(lines) - limit
    return ', '.join(lines[:limit]) + (f' + {more} more' if more > 0 else '')


def _customer_name(order):
    if order.user_id:
        return order.user.get_full_name() or order.user.username
    return order.guest_name or 'Guest'


class OrderListCreateView(generics.ListCreateAPIView):
    serializer_class = OrderSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return with_order_items(
            Order.objects.filter(user=self.request.user)
        ).order_by('-created_at')

    def perform_create(self, serializer):
        order = serializer.save(user=self.request.user)
        activity_log(
            self.request.user, 'order', 'Order Placed',
            target_type='order', target_id=order.id,
            target_label=f'Order #{order.id}',
            details={
                'items': _items_summary(order),
                'total': str(order.total_price),
                'payment': order.payment_method,
            },
        )

class OrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [permissions.IsAuthenticated]
    lookup_field = 'id'

    def get_queryset(self):
        return with_order_items(Order.objects.filter(user=self.request.user))

class IsDeliveryBoy(permissions.BasePermission):
    """Grants access only to authenticated users whose profile is user_type='delivery_boy'."""
    message = "Only delivery boys can access this endpoint."

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        try:
            return request.user.profile.user_type == 'delivery_boy'
        except UserProfile.DoesNotExist:
            return False


class DeliveryBoyOrderListView(generics.ListAPIView):
    serializer_class = DeliveryBoyOrderSerializer
    permission_classes = [IsDeliveryBoy]

    def get_queryset(self):
        profile = self.request.user.profile
        # Plain datetime bounds, not `__date` lookups: those compile to
        # CONVERT_TZ, which matches nothing on a MySQL server without its
        # timezone tables, and the list would come back empty (core/timeframes).
        since = local_day_start(timezone.localdate() - timedelta(days=1))

        return with_order_items(Order.objects.filter(
            assigned_delivery_boy=profile,
            show_to_rider=True,
        ).exclude(
            status='Cancelled'
        ).filter(
            Q(created_at__gte=since) |
            Q(delivery_assigned_at__gte=since) |
            Q(delivery_completed_at__gte=since)
        )).order_by('-is_pinned', '-created_at')

    def list(self, request, *args, **kwargs):
        # The customer-card lookups are batched for the whole page here —
        # a rider's list may hold dozens of orders and must stay O(1) queries.
        orders = list(self.get_queryset())
        context = self.get_serializer_context()
        context['rider_card_maps'] = rider_card_maps(orders)
        return Response(
            DeliveryBoyOrderSerializer(orders, many=True, context=context).data
        )


def _rider_online_amount(payload):
    """
    The amount a rider marked Online, or None if this submission is not that.

    Read from the shape the rider app has always sent (is_paid set, cash not
    received), so builds already on riders' phones work without an update.
    """
    if payload.get('cash_received') or not payload.get('is_paid'):
        return None
    try:
        amount = Decimal(str(payload.get('cash_amount') or 0))
    except InvalidOperation:
        return None
    return amount if amount > 0 else None


class DeliveryBoyOrderDetailView(generics.RetrieveUpdateAPIView):
    serializer_class = DeliveryBoyOrderSerializer
    permission_classes = [IsDeliveryBoy]
    lookup_field = 'id'

    def get_queryset(self):
        return with_order_items(Order.objects.filter(
            assigned_delivery_boy=self.request.user.profile,
            show_to_rider=True,
        ))
    
    def update(self, request, *args, **kwargs):
        instance = self.get_object()

        # A rider gets exactly one submission per order, and that submission
        # completes the delivery. Afterwards nothing on the order may move from
        # the rider side: the cash figure, the bottle count and the note are the
        # record of what happened at the door, and letting any of it be
        # rewritten would let the money move silently after the fact. Only the
        # office can correct a submitted delivery.
        #
        # The test is whether the order is FINISHED, not whether a timestamp was
        # ever stamped. Two reasons it is written this way:
        #
        #   `status` is included because the office closing an order must stick.
        #   Cancelling from the admin panel writes `status` alone and never
        #   touches delivery_status or its timestamp, so a rider holding a stale
        #   screen could otherwise resurrect a cancelled order to Delivered and
        #   charge the customer for a delivery the office had called off.
        #
        #   The bare timestamp is NOT enough on its own, because the old flow
        #   stamped it for 'Not Responding' and 'Not Needed' — orders left
        #   MID-FLIGHT to be re-attempted. Locking on the timestamp would strand
        #   every one of those as permanently un-deliverable.
        if (
            instance.status in ('Delivered', 'Cancelled')
            or instance.delivery_status == 'Delivered'
        ):
            return Response(
                {'error': 'This delivery is complete and can no longer be changed.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Submitting *is* delivering. The rider app no longer offers a status to
        # choose, so it is derived here rather than trusted from the request —
        # a client sending 'Not Responding' or 'Pending' cannot leave the order
        # half-submitted, and one sending 'Cancelled' cannot kill it.
        allowed_fields = ['delivery_notes', 'number_of_bottles',
                          'cash_received', 'cash_amount']
        data = {k: v for k, v in request.data.items() if k in allowed_fields}
        data['delivery_status'] = 'Delivered'
        if not instance.delivery_completed_at:
            data['delivery_completed_at'] = timezone.now()

        # Online is the customer's word, not money in the account, and the rider
        # cannot see the bank from the doorstep. It goes to the office as a claim
        # instead of the cash fields, which would post straight to the ledger.
        # For the same reason a rider can no longer mark an order paid: the old
        # request field is ignored, and only the office settles an order.
        online_amount = _rider_online_amount(request.data)
        if online_amount:
            data['cash_received'] = False
            data['cash_amount'] = 0

        # `status` and `delivery_status_updated_at` are read-only on
        # OrderSerializer, so DRF silently drops them from validated_data. These
        # are server-derived rather than client input, so they get written
        # straight to the model after the serializer has saved the rest.
        derived = {
            # What the admin panel and the customer's app both read.
            'status': 'Delivered',
            'delivery_status_updated_at': timezone.now(),
        }

        serializer = self.get_serializer(instance, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)

        if derived:
            for field, value in derived.items():
                setattr(instance, field, value)
            instance.save(update_fields=list(derived))
            # Re-serialize so the response carries the derived values too.
            serializer = self.get_serializer(instance)

        # Post the charge and the rider-collected cash to the customer's ledger.
        # This path used to bypass the balance entirely, so cash a rider took at
        # the door never showed up against the account.
        from ledger.service import claim_online_payment, sync_order
        sync_order(instance, actor=request.user)
        if online_amount:
            claim_online_payment(order=instance, amount=online_amount, actor=request.user)

        # Activity logging for rider delivery actions. One submission per order
        # means one entry, and it is always a completion.
        activity_log(
            request.user, 'rider', 'Delivery Completed',
            target_type='order', target_id=instance.id,
            target_label=f'Order #{instance.id}',
        )

        return Response(serializer.data)

@api_view(['GET'])
@permission_classes([IsDeliveryBoy])
def delivery_boy_stats(request):
    profile = request.user.profile
    counts = Order.objects.filter(assigned_delivery_boy=profile).aggregate(
        total=Count('id'),
        delivered=Count('id', filter=Q(status='Delivered')),
        pending=Count('id', filter=Q(status__in=['Processing', 'Shipped'])),
    )
    total_orders = counts['total']
    delivered_orders = counts['delivered']
    pending_orders = counts['pending']
    return Response({
        'total_orders': total_orders,
        'delivered_orders': delivered_orders,
        'pending_orders': pending_orders,
        'delivery_rate': delivered_orders / total_orders * 100 if total_orders > 0 else 0,
        'is_available': profile.is_available,
    })

@api_view(['POST'])
@permission_classes([IsDeliveryBoy])
def update_availability(request):
    profile = request.user.profile
    is_available = request.data.get('is_available')
    if is_available is not None:
        was_available = profile.is_available
        profile.is_available = bool(is_available)
        profile.save()
        if profile.is_available != was_available:
            activity_log(
                request.user, 'rider',
                'Went Online' if profile.is_available else 'Went Offline',
                target_type='staff', target_id=profile.id,
                target_label=request.user.get_full_name() or request.user.username,
            )
    return Response({'is_available': profile.is_available, 'message': 'Availability updated successfully'})

class RiderVisitCreateView(APIView):
    """
    POST /api/orders/delivery/visits/ — the NO NEED / NO RESPONSE buttons.

    Journals a doorstep outcome without touching the order status: the
    business may re-attempt the delivery, so the order keeps its normal
    lifecycle and the journal simply records what happened at the gate.
    """
    permission_classes = [IsDeliveryBoy]

    def post(self, request):
        payload = RiderVisitInputSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data

        try:
            order = Order.objects.select_related('user').get(pk=data['order'])
        except Order.DoesNotExist:
            return Response(
                {'order': 'Unknown order.'}, status=status.HTTP_400_BAD_REQUEST,
            )
        # The rider is request.user, never payload input — and they may only
        # journal against an order that is currently theirs to attempt.
        if order.assigned_delivery_boy_id != request.user.profile.id:
            return Response(
                {'detail': 'This order is not assigned to you.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if order.status in ('Delivered', 'Cancelled'):
            return Response(
                {'detail': f'This order is already {order.status.lower()}.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if order.user_id is None:
            return Response(
                {'detail': 'Guest orders have no customer account to journal '
                           'a visit against.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        visit = CustomerVisit.objects.create(
            rider=request.user,
            customer=order.user,
            order=order,
            outcome=data['outcome'],
            note=data['note'],
        )
        activity_log(
            request.user, 'rider', 'Visit Recorded',
            target_type='order', target_id=order.id,
            target_label=f'Order #{order.id}',
            details={'customer': order.user.username, 'outcome': visit.outcome},
        )
        return Response(
            CustomerVisitSerializer(visit).data, status=status.HTTP_201_CREATED,
        )


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def delivery_status_list(request):
    """
    Get list of available delivery statuses for mobile app
    """
    statuses = DeliveryStatus.objects.filter(is_active=True).order_by('order', 'name')
    serializer = DeliveryStatusSerializer(statuses, many=True)
    return Response(serializer.data)


# ─── Staff / admin views ───────────────────────────────────────────────────────


class RiderCustomerHistoryView(APIView):
    """
    GET /api/orders/delivery/customers/<user_id>/history/

    Returns a customer's remaining previous balance, bottle balance, recent
    orders (with item & payment details), and recent payments for an authorized
    rider (or staff/admin). Strictly enforces BOTH
    DeliverySettings.rider_can_view_customer_history AND
    UserProfile.can_view_customer_history, plus rider assignment scope.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, user_id):
        from ledger.models import LedgerEntry, PaymentClaim

        ds = DeliverySettings.load()
        if not user_can_view_customer_history(request.user, delivery_settings=ds):
            return Response(
                {'detail': 'You do not have permission to view customer history and remaining balance.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        profile = getattr(request.user, 'profile', None)
        user_type = getattr(profile, 'user_type', None)
        is_office = bool(
            request.user.is_superuser
            or (request.user.is_staff and user_type != 'delivery_boy')
            or user_type in ('admin', 'staff')
        )

        if not is_office:
            if user_type != 'delivery_boy' or not profile:
                return Response(
                    {'detail': 'Customer history access is restricted to authorized staff and riders.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            has_assignment = Order.objects.filter(
                user_id=user_id,
                assigned_delivery_boy=profile,
                show_to_rider=True,
            ).exists()
            if not has_assignment:
                return Response(
                    {'detail': 'You can only view history for customers assigned to you.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        customer = get_object_or_404(User.objects.select_related('profile'), pk=user_id)
        cust_profile = getattr(customer, 'profile', None)

        online_waiting = (
            PaymentClaim.objects.filter(
                customer_id=customer.id, status=PaymentClaim.WAITING,
            ).aggregate(total=Sum('amount'))['total']
            or Decimal('0.00')
        )
        raw_balance = Decimal(getattr(cust_profile, 'account_balance', 0) or 0)
        owed = (Decimal('0.00') - raw_balance - Decimal(online_waiting)).quantize(Decimal('0.01'))
        bottles_agg = LedgerEntry.objects.filter(customer_id=customer.id).aggregate(
            out=Sum('bottles_out'), inn=Sum('bottles_in'),
        )
        bottles_held = int((bottles_agg['out'] or 0) - (bottles_agg['inn'] or 0))

        base_orders = Order.objects.filter(user_id=customer.id, is_hidden=False)
        total_orders = base_orders.count()
        delivered_orders = base_orders.filter(status='Delivered').count()
        recent_orders_qs = base_orders.prefetch_related('items__product').order_by('-created_at')[:15]
        recent_orders = [
            {
                'id': o.id,
                'created_at': o.created_at.isoformat(),
                'status': o.status,
                'delivery_status': o.delivery_status,
                'total_price': str(Decimal(o.total_price or 0).quantize(Decimal('0.01'))),
                'gross_amount': str(Decimal(o.gross_amount or 0).quantize(Decimal('0.01'))),
                'discount_amount': str(Decimal(o.discount_amount or 0).quantize(Decimal('0.01'))),
                'payment_method': o.payment_method,
                'is_paid': o.is_paid,
                'cash_received': o.cash_received,
                'cash_amount': str(Decimal(o.cash_amount or 0).quantize(Decimal('0.01'))),
                'number_of_bottles': o.number_of_bottles,
                'shipping_address': o.shipping_address,
                'items': [
                    {
                        'id': it.id,
                        'product_name': it.product.name if it.product_id and it.product else 'Item',
                        'quantity': it.quantity,
                        'price': str(Decimal(it.price or 0).quantize(Decimal('0.01'))),
                    }
                    for it in o.items.all()
                ],
            }
            for o in recent_orders_qs
        ]

        recent_payments_qs = (
            LedgerEntry.objects.filter(
                customer_id=customer.id,
                reverses__isnull=True,
                reversal__isnull=True,
                entry_type__in=LedgerEntry.PAYMENT_TYPES,
            )
            .order_by('-entry_date', '-id')[:10]
        )
        recent_payments = [
            {
                'id': e.id,
                'entry_date': e.entry_date.isoformat(),
                'entry_type': e.entry_type,
                'entry_type_display': e.get_entry_type_display(),
                'amount': str(Decimal(e.amount or 0).quantize(Decimal('0.01'))),
                'description': e.description,
                'receipt_number': e.receipt_number,
            }
            for e in recent_payments_qs
        ]

        can_phone = is_office or ds.rider_can_call or ds.rider_can_whatsapp
        return Response({
            'customer': {
                'id': customer.id,
                'customer_code': cust_profile.customer_code if cust_profile else None,
                'name': customer.get_full_name() or customer.username,
                'phone_number': (cust_profile.phone_number if cust_profile and can_phone else None),
                'remaining_previous_balance': str(owed),
                'online_waiting': str(Decimal(online_waiting).quantize(Decimal('0.01'))),
                'bottles_held': bottles_held,
                'total_orders': total_orders,
                'delivered_orders': delivered_orders,
            },
            'recent_orders': recent_orders,
            'recent_payments': recent_payments,
        })


class CanAccessStaffReceipts(permissions.BasePermission):
    """Grants access to admins or non-rider staff explicitly permitted to print/share receipts."""

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if not (user_can_print_receipt(user) or user_can_share_receipt(user)):
            return False
        if user.is_superuser or user.is_staff:
            return True
        profile = getattr(user, 'profile', None)
        return getattr(profile, 'user_type', None) in ('staff', 'admin')


def _filter_order_queryset(qs, p):
    if p.get('show_hidden') != 'true':
        qs = qs.filter(is_hidden=False)
    if p.get('status'):
        qs = qs.filter(status=p['status'])
    if p.get('search'):
        q = p['search'].strip()
        if q.isdigit():
            qs = qs.filter(
                Q(id=int(q)) |
                Q(user__username__icontains=q) |
                Q(guest_name__icontains=q) |
                Q(guest_phone__icontains=q) |
                Q(shipping_address__icontains=q)
            )
        else:
            qs = qs.filter(
                Q(user__username__icontains=q) |
                Q(user__first_name__icontains=q) |
                Q(user__last_name__icontains=q) |
                Q(user__email__icontains=q) |
                Q(guest_name__icontains=q) |
                Q(guest_phone__icontains=q) |
                Q(shipping_address__icontains=q)
            )
    qs = scope_to_days(
        qs, 'created_at',
        parse_date(p['date_from']) if p.get('date_from') else None,
        parse_date(p['date_to']) if p.get('date_to') else None,
    )
    if p.get('is_paid') in ('true', 'false'):
        qs = qs.filter(is_paid=(p['is_paid'] == 'true'))
    return qs


class StaffOrderListView(generics.ListAPIView):
    """Read-only order list for staff members holding dynamic receipt permissions."""
    permission_classes = [CanAccessStaffReceipts]
    serializer_class = AdminOrderSerializer

    def get_queryset(self):
        qs = with_order_items(Order.objects.all()).order_by('-is_pinned', '-created_at')
        return _filter_order_queryset(qs, self.request.query_params)


class OrderReceiptPDFView(APIView):
    """
    GET /api/orders/<id>/receipt/?action=print|share

    Generates an itemized PDF receipt for an order. Access is dynamically
    governed per staff/rider account by UserProfile.can_print_receipt and
    UserProfile.can_share_receipt. Riders may only pull receipts for orders
    assigned to them (and visible to them).
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, id):
        from ledger.pdf import render_order_receipt

        action = (request.query_params.get('action') or '').strip().lower()
        if action == 'print' and not user_can_print_receipt(request.user):
            return Response(
                {'detail': 'You do not have permission to print receipts.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if action == 'share' and not user_can_share_receipt(request.user):
            return Response(
                {'detail': 'You do not have permission to share receipts.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        if not action and not (
            user_can_print_receipt(request.user) or user_can_share_receipt(request.user)
        ):
            return Response(
                {'detail': 'You do not have permission to access receipts.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        order = get_object_or_404(
            Order.objects.select_related(
                'user', 'user__profile', 'assigned_delivery_boy', 'assigned_delivery_boy__user'
            ).prefetch_related('items__product'),
            pk=id,
        )

        profile = getattr(request.user, 'profile', None)
        user_type = getattr(profile, 'user_type', None)

        if request.user.is_superuser or request.user.is_staff or user_type in ('admin', 'staff'):
            pass
        elif user_type == 'delivery_boy' and profile:
            if order.assigned_delivery_boy_id != profile.id or not order.show_to_rider:
                return Response(
                    {'detail': 'You can only access receipts for orders assigned to you.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        else:
            return Response(
                {'detail': 'Receipt access is restricted to authorized staff and riders.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        include_balance = user_can_view_customer_history(request.user)
        pdf = render_order_receipt(order, issued_by=request.user, include_balance=include_balance)
        disposition = 'inline' if action == 'print' else 'attachment'
        response = HttpResponse(pdf, content_type='application/pdf')
        response['Content-Disposition'] = f'{disposition}; filename="receipt-order-{order.id}.pdf"'
        response['Access-Control-Expose-Headers'] = 'Content-Disposition'

        try:
            activity_log(
                request.user,
                'rider' if user_type == 'delivery_boy' else 'order',
                'Order Receipt Shared' if action == 'share' else 'Order Receipt Printed',
                target_type='order',
                target_id=order.id,
                target_label=f'Order #{order.id}',
                details={'action': action or 'download'},
            )
        except Exception:
            pass

        return response


class IsStaff(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_staff)


class _DeliveryStatusLog(LoggedWritesMixin):
    log_noun = 'Delivery Status'
    watched_fields = ('name', 'is_active', 'order', 'color')


class AdminDeliveryStatusListCreateView(_DeliveryStatusLog, generics.ListCreateAPIView):
    """Staff-managed delivery statuses — includes retired ones.

    Separate from `delivery_status_list` above, which riders read: that one is
    filtered to active statuses and omits the on/off switch entirely.
    """
    permission_classes = [IsStaff]
    serializer_class = AdminDeliveryStatusSerializer
    queryset = DeliveryStatus.objects.all().order_by('order', 'name')
    pagination_class = None


class AdminDeliveryStatusDetailView(_DeliveryStatusLog, generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [IsStaff]
    serializer_class = AdminDeliveryStatusSerializer
    queryset = DeliveryStatus.objects.all()

    def destroy(self, request, *args, **kwargs):
        """Refuse to delete a status any order has ever been given.

        Orders store the status by name, so deleting the row would leave those
        deliveries labelled with something nothing can explain. Deactivating
        takes it off the rider's list while keeping the history readable.
        """
        instance = self.get_object()
        in_use = Order.objects.filter(delivery_status=instance.name).count()
        if in_use:
            return Response(
                {'detail': (
                    f'{in_use} order(s) already use "{instance.name}". '
                    'Turn it off instead of deleting it, so their history still reads correctly.'
                )},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)


class AdminOrderListView(generics.ListCreateAPIView):
    permission_classes = [IsStaff]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return AdminOrderCreateSerializer
        return AdminOrderSerializer

    def get_queryset(self):
        qs = with_order_items(Order.objects.all()).order_by('-is_pinned', '-created_at')
        return _filter_order_queryset(qs, self.request.query_params)

    def create(self, request, *args, **kwargs):
        # The auto-applied discount is untouchable without the dedicated
        # permission — is_staff alone is deliberately not enough.
        if request.data.get('discount_override') not in (None, ''):
            if not user_can_override_discount(request.user):
                return Response(
                    {'detail': 'You do not have permission to override the discount.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        serializer = AdminOrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = serializer.save()

        # Usually a no-op (a new order is not yet Delivered), but an admin can
        # create one already marked delivered.
        from ledger.service import sync_order
        sync_order(order, actor=request.user)

        activity_log(
            request.user, 'order', 'Order Created',
            target_type='order', target_id=order.id,
            target_label=f'Order #{order.id}',
            details={
                'customer': _customer_name(order),
                'items': _items_summary(order),
                'status': order.status,
                'total': str(order.total_price),
            },
        )
        auto_discount = getattr(order, '_auto_discount_amount', None)
        if auto_discount is not None:
            # Every override is audited: who, what billing computed, what they
            # replaced it with.
            activity_log(
                request.user, 'order', 'Discount Overridden',
                target_type='order', target_id=order.id,
                target_label=f'Order #{order.id}',
                details={
                    'customer': order.user.username if order.user else (order.guest_name or 'Guest'),
                    'auto_discount': str(auto_discount),
                    'override_discount': str(order.discount_amount),
                },
            )
        return Response(
            AdminOrderSerializer(order, context={'request': request}).data,
            status=status.HTTP_201_CREATED,
        )


class AdminOrderUpdateView(generics.UpdateAPIView):
    serializer_class = AdminOrderUpdateSerializer
    permission_classes = [IsStaff]
    lookup_field = 'id'
    queryset = Order.objects.all()
    http_method_names = ['patch', 'put']

    def update(self, request, *args, **kwargs):
        # Discount override requires the dedicated permission
        if request.data.get('discount_override') not in (None, ''):
            if not user_can_override_discount(request.user):
                return Response(
                    {'detail': 'You do not have permission to override the discount.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        instance = self.get_object()
        data = dict(request.data)

        # Capture values before mutation for activity logging
        old_status = instance.status
        old_rider_id = instance.assigned_delivery_boy_id
        old_hidden = instance.is_hidden
        old_pinned = instance.is_pinned
        old_total = instance.total_price
        old_address = instance.shipping_address

        if 'status' in data:
            new_status = data['status']
            if new_status == 'Shipped' and not instance.delivery_assigned_at:
                instance.delivery_assigned_at = timezone.now()
            elif new_status == 'Delivered' and not instance.delivery_completed_at:
                instance.delivery_completed_at = timezone.now()
            instance.save(update_fields=[
                f for f in ('delivery_assigned_at', 'delivery_completed_at')
                if getattr(instance, f) is not None
            ] or ['updated_at'])

        serializer = self.get_serializer(instance, data=data, partial=True)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)

        # Activity logging
        label = f'Order #{instance.id}'
        new_status = data.get('status')
        if new_status and new_status != old_status:
            activity_log(
                request.user, 'order', f'Order {new_status}',
                target_type='order', target_id=instance.id, target_label=label,
                details={'from': old_status, 'to': new_status},
            )
        if 'assigned_delivery_boy' in data:
            new_rider_id = data['assigned_delivery_boy']
            if new_rider_id != old_rider_id:
                activity_log(
                    request.user, 'order', 'Rider Assigned',
                    target_type='order', target_id=instance.id, target_label=label,
                    details={'rider_id': new_rider_id},
                )
        if 'is_hidden' in data:
            new_hidden = instance.is_hidden
            if new_hidden != old_hidden:
                activity_log(
                    request.user, 'order',
                    'Order Hidden' if new_hidden else 'Order Unhidden',
                    target_type='order', target_id=instance.id, target_label=label,
                )
        if 'is_pinned' in data:
            new_pinned = bool(instance.is_pinned)
            if new_pinned != old_pinned:
                instance.pinned_at = timezone.now() if new_pinned else None
                instance.save(update_fields=['pinned_at'])
                activity_log(
                    request.user, 'order',
                    'Order Pinned for Rider' if new_pinned else 'Order Unpinned',
                    target_type='order', target_id=instance.id, target_label=label,
                )
        if 'items' in data:
            activity_log(
                request.user, 'order', 'Order Items Updated',
                target_type='order', target_id=instance.id, target_label=label,
                details={'old_total': str(old_total), 'new_total': str(instance.total_price)},
            )
        if ('house_number' in data or 'shipping_address' in data or 'area' in data) and instance.shipping_address != old_address:
            activity_log(
                request.user, 'order', 'Order Address Updated',
                target_type='order', target_id=instance.id, target_label=label,
                details={'address': instance.shipping_address},
            )
        auto_discount = getattr(instance, '_auto_discount_amount', None)
        if auto_discount is not None:
            activity_log(
                request.user, 'order', 'Discount Overridden',
                target_type='order', target_id=instance.id,
                target_label=label,
                details={
                    'customer': instance.user.username if instance.user else (instance.guest_name or 'Guest'),
                    'auto_discount': str(auto_discount),
                    'override_discount': str(instance.discount_amount),
                },
            )

        return Response(AdminOrderSerializer(instance, context={'request': request}).data)


class AdminVisitListView(APIView):
    """
    GET /api/orders/admin/visits/ — the visit journal for staff.

    Query params:
        customer  — User id
        rider     — User id
        date_from / date_to — YYYY-MM-DD, on the visit's creation date
        limit     — default 100, max 500
        offset    — default 0
    """
    permission_classes = [IsStaff]

    DEFAULT_LIMIT = 100
    MAX_LIMIT = 500

    def get(self, request):
        qs = (
            CustomerVisit.objects
            .select_related('rider', 'customer', 'order')
            .order_by('-created_at')
        )
        p = request.query_params
        for param, field in (('customer', 'customer_id'), ('rider', 'rider_id')):
            if p.get(param):
                try:
                    qs = qs.filter(**{field: int(p[param])})
                except (TypeError, ValueError):
                    return Response(
                        {param: 'Expected a user id.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        days = {}
        for param in ('date_from', 'date_to'):
            if p.get(param):
                try:
                    days[param] = datetime.strptime(p[param], '%Y-%m-%d').date()
                except ValueError:
                    return Response(
                        {param: 'Expected YYYY-MM-DD.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
        qs = scope_to_days(
            qs, 'created_at', days.get('date_from'), days.get('date_to'),
        )

        total = qs.count()
        try:
            limit = min(int(p.get('limit', self.DEFAULT_LIMIT)), self.MAX_LIMIT)
        except (TypeError, ValueError):
            limit = self.DEFAULT_LIMIT
        try:
            offset = max(int(p.get('offset', 0)), 0)
        except (TypeError, ValueError):
            offset = 0

        rows = qs[offset:offset + limit]
        return Response({
            'count': total,
            'limit': limit,
            'offset': offset,
            'results': CustomerVisitSerializer(rows, many=True).data,
        })


class AdminOrderSummaryView(APIView):
    """Headline order stats for the admin dashboard.

    `date_from` / `date_to` (YYYY-MM-DD, both inclusive) scope every figure to
    that window. Sending neither leaves the numbers all-time, so the callers
    that predate the dashboard's period filter keep the totals they always
    showed. `today_orders` / `today_revenue` are always literally today,
    whatever range is asked for — they are a fixed reference point, not part of
    the selected period.
    """
    permission_classes = [IsStaff]

    def get(self, request):
        bounds = {}
        for key in ('date_from', 'date_to'):
            raw = (request.query_params.get(key) or '').strip()
            if not raw:
                continue
            parsed = parse_date(raw)
            if parsed is None:
                return Response(
                    {key: 'Expected a date in YYYY-MM-DD format.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            bounds[key] = parsed

        if len(bounds) == 2 and bounds['date_from'] > bounds['date_to']:
            return Response(
                {'date_from': 'Start date cannot be after the end date.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        visible = Order.objects.filter(is_hidden=False)
        qs = scope_to_days(
            visible, 'created_at',
            bounds.get('date_from'), bounds.get('date_to'),
        )

        # localdate(), not now().date(): the project runs in Asia/Karachi, so
        # the UTC date would report yesterday's figures between midnight and 5am.
        today = timezone.localdate()
        today_qs = scope_to_days(visible, 'created_at', today, today)

        # Two queries, not eleven: every figure is a filtered count or sum over
        # the same rows, and each separate query cost a database round trip.
        figures = qs.aggregate(
            total=Count('id'),
            pending=Count('id', filter=Q(status='Pending')),
            processing=Count('id', filter=Q(status='Processing')),
            shipped=Count('id', filter=Q(status='Shipped')),
            delivered=Count('id', filter=Q(status='Delivered')),
            cancelled=Count('id', filter=Q(status='Cancelled')),
            paid_count=Count('id', filter=Q(is_paid=True)),
            unpaid_count=Count('id', filter=Q(is_paid=False)),
            # Revenue over the selected window; equals all-time when unscoped.
            revenue=Sum('total_price'),
        )
        today_figures = today_qs.aggregate(orders=Count('id'), revenue=Sum('total_price'))

        return Response({
            'total': figures['total'],
            'pending': figures['pending'],
            'processing': figures['processing'],
            'shipped': figures['shipped'],
            'delivered': figures['delivered'],
            'cancelled': figures['cancelled'],
            'paid_count': figures['paid_count'],
            'unpaid_count': figures['unpaid_count'],
            'revenue': float(figures['revenue'] or 0),
            'today_orders': today_figures['orders'],
            'today_revenue': float(today_figures['revenue'] or 0),
        })


class DeliveryBoyListView(APIView):
    permission_classes = [IsStaff]

    def get(self, request):
        profiles = UserProfile.objects.filter(
            user_type='delivery_boy'
        ).select_related('user').order_by('user__username')
        data = [
            {
                'id': p.pk,
                'name': p.user.get_full_name() or p.user.username,
                'is_available': p.is_available,
            }
            for p in profiles
        ]
        return Response(data)


@api_view(['GET'])
@permission_classes([IsStaff])
def address_suggestions(request):
    """Return up to 10 distinct addresses from order history matching ?q=."""
    q = (request.query_params.get('q') or '').strip()
    if len(q) < 2:
        return Response([])
    addresses = (
        Order.objects.filter(shipping_address__icontains=q)
        .values_list('shipping_address', flat=True)
        .distinct()
        .order_by('shipping_address')[:10]
    )
    return Response(list(addresses))


@api_view(['GET'])
@permission_classes([IsStaff])
def customer_order_stats(request, user_id):
    """Return order stats for a registered customer."""
    try:
        user = User.objects.select_related('profile').get(pk=user_id)
    except User.DoesNotExist:
        return Response({'error': 'User not found'}, status=404)

    qs = Order.objects.filter(user=user)
    total_orders = qs.count()
    delivered = qs.filter(status='Delivered')
    delivered_count = delivered.count()
    total_bottles = (
        OrderItem.objects.filter(order__user=user, order__status='Delivered')
        .aggregate(total=Sum('quantity'))['total'] or 0
    )
    last_order = qs.order_by('-created_at').values('created_at').first()
    balance = None
    try:
        balance = float(user.profile.account_balance)
    except Exception:
        pass

    return Response({
        'total_orders': total_orders,
        'delivered_count': delivered_count,
        'total_bottles': total_bottles,
        'last_order_date': last_order['created_at'] if last_order else None,
        'account_balance': balance,
    })


# ── Message templates (WhatsApp / SMS) ────────────────────────────────────────

DEFAULT_MESSAGE_TEMPLATES = [
    {
        'name': 'Order Info (Standard)',
        'category': 'order_info',
        'is_default': True,
        'content': (
            "{business_name}\n\n"
            "Hello {customer_name},\n"
            "Regarding your order #{order_id}:\n\n"
            "📦 Order Items:\n"
            "{items_list}\n\n"
            "📍 Delivery Address:\n"
            "{delivery_address}\n\n"
            "💰 Payment Summary:\n"
            "• This Order: {order_total}\n"
            "{previous_balance_line}\n"
            "─────────────────\n"
            "Total Payable: {total_payable}\n"
            "{payment_instruction}\n\n"
            "Thank you for choosing us! 💧"
        ),
    },
    {
        'name': 'Order Dispatch (On The Way)',
        'category': 'order_dispatch',
        'is_default': True,
        'content': (
            "{business_name}\n\n"
            "Hello {customer_name},\n"
            "I am on my way with your order #{order_id}. 🚚\n\n"
            "📦 Order Items:\n"
            "{items_list}\n\n"
            "📍 Delivery Address:\n"
            "{delivery_address}\n\n"
            "💰 Payment Summary:\n"
            "• This Order: {order_total}\n"
            "{previous_balance_line}\n"
            "─────────────────\n"
            "Total Payable: {total_payable}\n"
            "{payment_instruction}\n\n"
            "Thank you for choosing us! 💧"
        ),
    },
    {
        'name': 'Payment Reminder',
        'category': 'payment_reminder',
        'is_default': True,
        'content': (
            "{business_name}\n\n"
            "Hello {customer_name},\n"
            "This is a gentle payment reminder regarding your water delivery account:\n\n"
            "💰 Outstanding Due: {previous_balance}\n"
            "Last Order: #{order_id} ({order_total})\n\n"
            "Please clear your pending balance at your earliest convenience. "
            "If already paid, please ignore this notice.\n\n"
            "Thank you for choosing {business_name}! 💧"
        ),
    },
]


def ensure_default_templates():
    if not MessageTemplate.objects.exists():
        for tpl in DEFAULT_MESSAGE_TEMPLATES:
            MessageTemplate.objects.create(**tpl)


class MessageTemplateListCreateView(generics.ListCreateAPIView):
    """List message templates or create a new one.

    GET is open to all authenticated users (including delivery boys sending dispatch messages).
    POST is staff only.
    """
    serializer_class = MessageTemplateSerializer

    def get_permissions(self):
        if self.request.method == 'GET':
            return [permissions.IsAuthenticated()]
        return [IsStaff()]

    def get_queryset(self):
        ensure_default_templates()
        qs = MessageTemplate.objects.all()
        cat = self.request.query_params.get('category')
        if cat:
            qs = qs.filter(category=cat)
        return qs

    def perform_create(self, serializer):
        tpl = serializer.save()
        activity_log(
            self.request.user, 'settings', 'Message Template Created',
            target_type='message_template', target_id=tpl.id, target_label=tpl.name,
        )


class MessageTemplateDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Retrieve, update or delete a message template. Staff only."""
    permission_classes = [IsStaff]
    serializer_class = MessageTemplateSerializer
    queryset = MessageTemplate.objects.all()

    def perform_update(self, serializer):
        tpl = serializer.save()
        activity_log(
            self.request.user, 'settings', 'Message Template Updated',
            target_type='message_template', target_id=tpl.id, target_label=tpl.name,
        )

    def perform_destroy(self, instance):
        name = instance.name
        tid = instance.id
        instance.delete()
        activity_log(
            self.request.user, 'settings', 'Message Template Deleted',
            target_type='message_template', target_id=tid, target_label=name,
        )


class MessageTemplateSetDefaultView(APIView):
    """Set a message template as default for its category."""
    permission_classes = [IsStaff]

    def post(self, request, pk):
        try:
            tpl = MessageTemplate.objects.get(pk=pk)
        except MessageTemplate.DoesNotExist:
            return Response({'error': 'Template not found'}, status=status.HTTP_404_NOT_FOUND)

        tpl.is_default = True
        tpl.save()
        activity_log(
            request.user, 'settings', 'Message Template Set Default',
            target_type='message_template', target_id=tpl.id, target_label=tpl.name,
        )
        return Response(MessageTemplateSerializer(tpl).data)


class DeliverySettingsView(APIView):
    """
    Delivery & Rider contact settings.
    GET: Authenticated users (riders, staff, admin) can read settings.
    PATCH: Staff/Admin only (IsStaff) can update settings.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        settings = DeliverySettings.load()
        return Response(DeliverySettingsSerializer(settings).data)

    def patch(self, request):
        if not (request.user and request.user.is_staff):
            return Response(
                {'detail': 'Only staff or admin can change delivery settings.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        settings = DeliverySettings.load()
        serializer = DeliverySettingsSerializer(settings, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        activity_log(
            request.user, 'settings', 'Delivery Settings Updated',
            target_type='delivery_settings', target_id=settings.id,
            target_label='Delivery Settings',
            details=serializer.data,
        )
        return Response(serializer.data)

