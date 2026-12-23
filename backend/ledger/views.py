from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation

from django.contrib.auth.models import User
from django.db.models import Max, Q, Sum
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import UserProfile
from activities.service import log as activity_log

from . import service
from .models import LedgerEntry, PaymentAccount, PaymentClaim
from .permissions import CanRecordPayment, CanViewLedger, CanVoidLedger
from .serializers import (
    BusinessSettingsSerializer,
    ClaimNotFoundSerializer,
    ConfirmClaimSerializer,
    LedgerEntrySerializer,
    ManualEntrySerializer,
    PaymentClaimSerializer,
    ReceivableSerializer,
    RecordPaymentSerializer,
    VoidEntrySerializer,
    PaymentAccountSerializer, PaymentAccountWriteSerializer,
)
from .statement import build_statement, customer_summary

DEFAULT_LIMIT = 100
MAX_LIMIT = 500


def _parse_date(raw):
    if not raw:
        return None
    try:
        return datetime.strptime(raw, '%Y-%m-%d').date()
    except ValueError:
        return None


def _paginate(request, rows):
    """`{count, results}` with limit/offset — matches the activities app."""
    try:
        limit = min(int(request.query_params.get('limit', DEFAULT_LIMIT)), MAX_LIMIT)
    except (TypeError, ValueError):
        limit = DEFAULT_LIMIT
    try:
        offset = max(int(request.query_params.get('offset', 0)), 0)
    except (TypeError, ValueError):
        offset = 0
    return rows[offset:offset + limit], limit, offset


def _attach_pdf(response, filename):
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    # Without this the browser can't read the filename cross-origin, which is
    # what the web client's apiDownload helper relies on.
    response['Access-Control-Expose-Headers'] = 'Content-Disposition'
    return response


# ─── Public business contact ─────────────────────────────────────────────────

@api_view(['GET', 'PATCH'])
@permission_classes([AllowAny])
def business_info(request):
    """
    Business name, phone and address for the customer-facing "contact us"
    button. Public on purpose — it is the same information printed on every
    receipt — and served from the database so the number can be changed from
    the admin panel without shipping a new app build.

    PATCH edits the admin-configurable slice. The permission is checked in the
    body rather than via permission_classes because GET on this same URL must
    keep working for signed-out customers.
    """
    from .models import LedgerSettings

    cfg = LedgerSettings.load()

    if request.method == 'PATCH':
        user = request.user
        is_admin = bool(
            user and user.is_authenticated and (
                user.is_staff or user.is_superuser or
                getattr(getattr(user, 'profile', None), 'user_type', None) in ('admin', 'staff')
            )
        )
        if not is_admin:
            return Response(
                {'detail': 'Administrators only.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = BusinessSettingsSerializer(cfg, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        cfg = serializer.save()
        try:
            activity_log(
                request.user, 'settings', f'Business Settings Updated: {cfg.business_name}',
                target_type='settings', target_id=cfg.pk, target_label='Business',
            )
        except Exception:
            pass

    payload = {
        'name': cfg.business_name,
        'business_name': cfg.business_name,
        'phone': cfg.business_phone,
        'address': cfg.business_address,
        'share_location_label': cfg.share_location_label,
        'order_success_message': cfg.order_success_message or 'Your order is under process',
    }
    # Contact details are public (the storefront's "contact us" button needs
    # them signed-out). The bank account is not: it is given out freely to
    # customers, but there is no reason to leave it on an anonymous endpoint for
    # anything on the internet to scrape. Any signed-in user may see it — riders
    # quote it at the door, customers pay into it.
    if request.user and request.user.is_authenticated:
        payload.update(_payment_details_payload(cfg, request))
    return Response(payload)


def _payment_details_payload(cfg, request):
    """The account a customer can transfer to, as the rider app renders it.

    `has_details` saves every caller from re-deriving "is this configured at
    all" — the rider page shows a set-up-required message rather than a card of
    blank rows when the office has not filled these in.
    """
    accounts = list(
        PaymentAccount.objects.filter(is_active=True).order_by('sort_order', 'id')
    )
    serialized = PaymentAccountSerializer(
        accounts, many=True, context={'request': request},
    ).data

    # The flat payment_* keys are the OLD single-account shape. Rider builds
    # already installed read them and know nothing about `payment_accounts`, so
    # the first active account is mirrored back into them. Dropping these keys
    # would blank the Pay tab on every phone that has not been updated — and
    # this project ships by hand, so that is most of them for a while.
    primary = accounts[0] if accounts else None
    if primary is not None:
        first = serialized[0]
        legacy = {
            'payment_account_title': primary.account_title,
            'payment_account_number': primary.account_number or primary.iban,
            'payment_bank_name': primary.bank_name,
            'payment_qr': first['qr'],
            'payment_instructions': primary.instructions,
        }
    else:
        qr = cfg.payment_qr
        legacy = {
            'payment_account_title': cfg.payment_account_title,
            'payment_account_number': cfg.payment_account_number,
            'payment_bank_name': cfg.payment_bank_name,
            # Absolute so the mobile app can load it without knowing the API host.
            'payment_qr': request.build_absolute_uri(qr.url) if qr else None,
            'payment_instructions': cfg.payment_instructions,
        }

    return {
        **legacy,
        'payment_accounts': serialized,
        'has_payment_details': bool(
            serialized
            or legacy['payment_account_number']
            or legacy['payment_account_title']
            or legacy['payment_qr']
        ),
    }


# ─── Receivables ─────────────────────────────────────────────────────────────

RECEIVABLE_STATUSES = ('owing', 'credit', 'settled', 'all')
RECEIVABLE_SORTS = ('balance_desc', 'balance_asc', 'name', 'last_payment', 'bottles_desc', 'code')


def _query_decimal(raw):
    """A money bound from the query string, or None when blank or not a number."""
    if raw in (None, ''):
        return None
    try:
        return Decimal(str(raw).replace(',', ''))
    except (InvalidOperation, ValueError):
        return None


def _query_int(raw):
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return None
    return value if value >= 0 else None


def _customer_q(text):
    """Who the customer is: name, username, phone or account code."""
    return (
        Q(user__username__icontains=text)
        | Q(user__first_name__icontains=text)
        | Q(user__last_name__icontains=text)
        | Q(phone_number__icontains=text)
        | Q(customer_code__icontains=text)
    )


def _address_q(text):
    """Where the customer lives: the profile address or any saved address."""
    return (
        Q(address__icontains=text)
        | Q(house_number__icontains=text)
        | Q(block__icontains=text)
        | Q(area__icontains=text)
        | Q(user__addresses__address__icontains=text)
        | Q(user__addresses__house_number__icontains=text)
        | Q(user__addresses__block__icontains=text)
        | Q(user__addresses__area__icontains=text)
    )


@api_view(['GET'])
@permission_classes([CanViewLedger])
def receivables(request):
    """
    Every customer with their balance, most-owing first, with the filters the
    office chases money by.

    Query params (all optional, all combinable):
        customer     name, username, phone or account code
        address      house, block, area or full address — saved addresses too
        search       either of the above (kept for builds already installed)
        area         one area, matched exactly (case ignored)
        status       owing | credit | settled | all   (only_owing=true = owing)
        min_balance  owed amount at least this much
        max_balance  owed amount at most this much
        bottles      held | none
        no_payment_days  nothing paid in this many days (or never paid)
        sort         balance_desc | balance_asc | name | last_payment | bottles_desc | code

    `summary` totals every matching customer, not just the returned page.
    """
    params = request.query_params
    search = (params.get('search') or '').strip()
    customer_text = (params.get('customer') or '').strip()
    address_text = (params.get('address') or '').strip()
    area = (params.get('area') or '').strip()

    status_filter = (params.get('status') or '').strip().lower()
    if status_filter not in RECEIVABLE_STATUSES:
        only_owing = (params.get('only_owing') or '').lower() in ('1', 'true', 'yes')
        status_filter = 'owing' if only_owing else 'all'

    min_balance = _query_decimal(params.get('min_balance'))
    max_balance = _query_decimal(params.get('max_balance'))
    bottles_filter = (params.get('bottles') or '').strip().lower()
    no_payment_days = _query_int(params.get('no_payment_days'))
    sort = (params.get('sort') or '').strip().lower()
    if sort not in RECEIVABLE_SORTS:
        sort = 'balance_desc'

    totals = {
        row['customer_id']: row
        for row in LedgerEntry.objects.values('customer_id').annotate(
            amount=Sum('amount'), out=Sum('bottles_out'), inn=Sum('bottles_in'),
        )
    }

    profiles = (
        UserProfile.objects.filter(user_type='customer')
        .select_related('user')
    )
    if search:
        profiles = profiles.filter(_customer_q(search) | _address_q(search))
    if customer_text:
        profiles = profiles.filter(_customer_q(customer_text))
    if address_text:
        profiles = profiles.filter(_address_q(address_text))
    if area:
        profiles = profiles.filter(Q(area__iexact=area) | Q(user__addresses__area__iexact=area))
    # The address joins can match one customer through several saved
    # addresses; each customer must still appear once.
    if search or address_text or area:
        profiles = profiles.distinct()

    # Last-activity dates for everyone in two queries rather than two per row.
    last_entry_dates = {
        row['customer_id']: row['last']
        for row in LedgerEntry.objects.values('customer_id').annotate(last=Max('entry_date'))
    }
    last_payment_dates = {
        row['customer_id']: row['last']
        for row in LedgerEntry.objects
        .filter(entry_type__in=LedgerEntry.PAYMENT_TYPES)
        .values('customer_id').annotate(last=Max('entry_date'))
    }

    paid_before = (
        timezone.localdate() - timedelta(days=no_payment_days)
        if no_payment_days is not None else None
    )

    rows = []
    for profile in profiles:
        agg = totals.get(profile.user_id)
        balance = -(agg['amount'] if agg else 0)
        bottles_held = int((agg['out'] or 0) - (agg['inn'] or 0)) if agg else 0
        last_payment = last_payment_dates.get(profile.user_id)

        if status_filter == 'owing' and balance <= 0:
            continue
        if status_filter == 'credit' and balance >= 0:
            continue
        if status_filter == 'settled' and balance != 0:
            continue
        if min_balance is not None and balance < min_balance:
            continue
        if max_balance is not None and balance > max_balance:
            continue
        if bottles_filter == 'held' and bottles_held <= 0:
            continue
        if bottles_filter == 'none' and bottles_held != 0:
            continue
        if paid_before is not None and last_payment and last_payment > paid_before:
            continue

        rows.append({
            'id': profile.user_id,
            'username': profile.user.username,
            'name': profile.user.get_full_name() or profile.user.username,
            'customer_code': profile.customer_code,
            'phone': profile.phone_number,
            'address': profile.address,
            'area': profile.area,
            'balance': balance,
            'bottles_held': bottles_held,
            'last_entry_date': last_entry_dates.get(profile.user_id),
            'last_payment_date': last_payment,
        })

    _sort_receivables(rows, sort)
    owed = [r['balance'] for r in rows if r['balance'] > 0]
    credit = [-r['balance'] for r in rows if r['balance'] < 0]
    page, limit, offset = _paginate(request, rows)
    return Response({
        'count': len(rows),
        'limit': limit,
        'offset': offset,
        'summary': {
            'total_owed': sum(owed, Decimal('0')),
            'total_credit': sum(credit, Decimal('0')),
            'owing_count': len(owed),
            'credit_count': len(credit),
        },
        'results': ReceivableSerializer(page, many=True).data,
    })


def _sort_receivables(rows, sort):
    """Order in place. Ties fall back to name so the list does not shuffle."""
    by_name = lambda r: (r['name'] or '').lower()  # noqa: E731
    rows.sort(key=by_name)
    if sort == 'balance_asc':
        rows.sort(key=lambda r: r['balance'])
    elif sort == 'name':
        pass
    elif sort == 'last_payment':
        # Never paid first, then the longest wait — the order you chase in.
        rows.sort(key=lambda r: (r['last_payment_date'] is not None, r['last_payment_date'] or date.min))
    elif sort == 'bottles_desc':
        rows.sort(key=lambda r: r['bottles_held'], reverse=True)
    elif sort == 'code':
        rows.sort(key=lambda r: (not r['customer_code'], r['customer_code'] or ''))
    else:
        rows.sort(key=lambda r: r['balance'], reverse=True)


# ─── Statement ───────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewLedger])
def statement(request, user_id):
    customer = get_object_or_404(User, pk=user_id)
    data = build_statement(
        customer,
        start=_parse_date(request.query_params.get('start')),
        end=_parse_date(request.query_params.get('end')),
        entry_type=request.query_params.get('entry_type') or None,
        source=request.query_params.get('source') or None,
        kind=request.query_params.get('kind') or None,
    )
    page, limit, offset = _paginate(request, data['rows'])
    profile = UserProfile.objects.filter(user=customer).first()

    return Response({
        'customer': {
            'id': customer.pk,
            'name': customer.get_full_name() or customer.username,
            'username': customer.username,
            'customer_code': getattr(profile, 'customer_code', None),
            'phone': getattr(profile, 'phone_number', None),
            'address': getattr(profile, 'address', None),
        },
        'period': data['period'],
        'opening_balance': data['opening_balance'],
        'closing_balance': data['closing_balance'],
        'opening_stock': data['opening_stock'],
        'closing_stock': data['closing_stock'],
        'totals': data['totals'],
        'count': data['count'],
        'limit': limit,
        'offset': offset,
        'results': LedgerEntrySerializer(page, many=True).data,
    })


@api_view(['GET'])
@permission_classes([CanViewLedger])
def summary(request, user_id):
    customer = get_object_or_404(User, pk=user_id)
    return Response(customer_summary(customer))


# ─── Writes ──────────────────────────────────────────────────────────────────

class RecordPaymentView(APIView):
    permission_classes = [CanRecordPayment]

    def post(self, request):
        payload = RecordPaymentSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data

        customer = get_object_or_404(User, pk=data['customer_id'])
        service.ensure_customer_code(customer)
        try:
            entry = service.record_payment(
                customer=customer,
                amount=data['amount'],
                payment_method=data['payment_method'],
                entry_date=data.get('entry_date'),
                reference=data.get('reference', ''),
                notes=data.get('notes', ''),
                actor=request.user,
            )
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        activity_log(
            request.user, 'customer', 'Payment Recorded',
            target_type='ledger_entry', target_id=entry.pk,
            target_label=entry.receipt_number,
            details={'customer': customer.username, 'amount': str(entry.amount)},
        )
        return Response(LedgerEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


class ManualEntryView(APIView):
    permission_classes = [CanRecordPayment]

    def post(self, request):
        payload = ManualEntrySerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data

        customer = get_object_or_404(User, pk=data['customer_id'])
        service.ensure_customer_code(customer)
        try:
            entry = service.post_manual(
                customer=customer,
                entry_type=data['entry_type'],
                amount=data['amount'],
                description=data['description'],
                entry_date=data.get('entry_date'),
                notes=data.get('notes', ''),
                bottles_out=data.get('bottles_out', 0),
                bottles_in=data.get('bottles_in', 0),
                actor=request.user,
            )
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        activity_log(
            request.user, 'customer', 'Ledger Entry Posted',
            target_type='ledger_entry', target_id=entry.pk,
            target_label=entry.get_entry_type_display(),
            details={'customer': customer.username, 'amount': str(entry.amount)},
        )
        return Response(LedgerEntrySerializer(entry).data, status=status.HTTP_201_CREATED)


class VoidEntryView(APIView):
    permission_classes = [CanVoidLedger]

    def post(self, request, pk):
        entry = get_object_or_404(LedgerEntry, pk=pk)
        payload = VoidEntrySerializer(data=request.data)
        payload.is_valid(raise_exception=True)

        try:
            reversal = service.void_entry(
                entry, reason=payload.validated_data['reason'], actor=request.user,
            )
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        activity_log(
            request.user, 'customer', 'Ledger Entry Voided',
            target_type='ledger_entry', target_id=entry.pk,
            target_label=entry.receipt_number or str(entry.pk),
            details={'reason': payload.validated_data['reason']},
        )
        return Response(LedgerEntrySerializer(reversal).data, status=status.HTTP_201_CREATED)


# ─── Online payment claims ───────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewLedger])
def payment_claims(request):
    """
    The office's online payments list, oldest first so nothing sits forgotten.
    Defaults to what still needs checking; `?status=` opens the closed ones.
    """
    claim_status = request.query_params.get('status') or PaymentClaim.WAITING
    claims = (
        PaymentClaim.objects.filter(status=claim_status)
        .select_related('customer', 'customer__profile', 'order', 'claimed_by', 'resolved_by', 'entry')
        .order_by('created_at', 'id')
    )

    search = (request.query_params.get('search') or '').strip()
    if search:
        claims = claims.filter(
            Q(customer__username__icontains=search)
            | Q(customer__first_name__icontains=search)
            | Q(customer__last_name__icontains=search)
            | Q(customer__profile__phone_number__icontains=search)
            | Q(customer__profile__customer_code__icontains=search)
            | Q(order__guest_name__icontains=search)
            | Q(order__guest_phone__icontains=search)
        )

    page, limit, offset = _paginate(request, claims)
    return Response({
        'count': claims.count(),
        'total_amount': claims.aggregate(total=Sum('amount'))['total'] or 0,
        'limit': limit,
        'offset': offset,
        'results': PaymentClaimSerializer(page, many=True).data,
    })


class ConfirmClaimView(APIView):
    """The money is in the bank: post the payment and close the claim."""

    permission_classes = [CanRecordPayment]

    def post(self, request, pk):
        claim = get_object_or_404(PaymentClaim, pk=pk)
        payload = ConfirmClaimSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data

        if claim.customer_id:
            service.ensure_customer_code(claim.customer)
        try:
            claim = service.confirm_claim(
                claim,
                reference=data['reference'],
                entry_date=data.get('entry_date'),
                actor=request.user,
            )
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        activity_log(
            request.user, 'customer', 'Online Payment Confirmed',
            target_type='payment_claim', target_id=claim.pk,
            target_label=claim.entry.receipt_number if claim.entry else f'Claim #{claim.pk}',
            details={'amount': str(claim.amount), 'reference': claim.reference},
        )
        return Response(PaymentClaimSerializer(claim).data)


class ClaimNotFoundView(APIView):
    """The bank does not show it. Nothing moves, and it can still be confirmed."""

    permission_classes = [CanRecordPayment]

    def post(self, request, pk):
        claim = get_object_or_404(PaymentClaim, pk=pk)
        payload = ClaimNotFoundSerializer(data=request.data)
        payload.is_valid(raise_exception=True)

        try:
            claim = service.mark_claim_not_found(
                claim, note=payload.validated_data['note'], actor=request.user,
            )
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        activity_log(
            request.user, 'customer', 'Online Payment Not Found',
            target_type='payment_claim', target_id=claim.pk,
            target_label=f'Claim #{claim.pk}',
            details={'amount': str(claim.amount), 'note': claim.note},
        )
        return Response(PaymentClaimSerializer(claim).data)


# ─── Documents ───────────────────────────────────────────────────────────────

@api_view(['GET'])
@permission_classes([CanViewLedger])
def receipt_pdf(request, pk):
    from accounts.permissions import user_can_print_receipt, user_can_share_receipt
    from .pdf import render_receipt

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

    entry = get_object_or_404(LedgerEntry, pk=pk)
    if entry.entry_type not in LedgerEntry.PAYMENT_TYPES:
        return Response(
            {'detail': 'Receipts are only available for payment entries.'},
            status=status.HTTP_404_NOT_FOUND,
        )

    pdf = render_receipt(entry)
    name = entry.receipt_number or f'entry-{entry.pk}'
    response = HttpResponse(pdf, content_type='application/pdf')
    disposition = 'inline' if action == 'print' else 'attachment'
    response['Content-Disposition'] = f'{disposition}; filename="receipt-{name}.pdf"'
    response['Access-Control-Expose-Headers'] = 'Content-Disposition'
    return response


@api_view(['GET'])
@permission_classes([CanViewLedger])
def statement_pdf(request, user_id):
    from .pdf import render_statement

    customer = get_object_or_404(User, pk=user_id)
    service.ensure_customer_code(customer)
    data = build_statement(
        customer,
        start=_parse_date(request.query_params.get('start')),
        end=_parse_date(request.query_params.get('end')),
        entry_type=request.query_params.get('entry_type') or None,
        source=request.query_params.get('source') or None,
        kind=request.query_params.get('kind') or None,
    )
    pdf = render_statement(data)
    period = data['period']
    suffix = f"{period['start'] or 'all'}_to_{period['end'] or 'date'}"
    return _attach_pdf(
        HttpResponse(pdf, content_type='application/pdf'),
        f'statement-{customer.username}-{suffix}.pdf',
    )


# ─── Payment accounts ────────────────────────────────────────────────────────

class AdminPaymentAccountListCreateView(APIView):
    """
    GET  /api/ledger/admin/payment-accounts/   every account, active or not
    POST /api/ledger/admin/payment-accounts/   add one (multipart for the QR)

    Staff only. Riders and customers read the active ones through
    /api/ledger/business/, which is where they already look.
    """

    permission_classes = [CanViewLedger]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        qs = PaymentAccount.objects.all().order_by('sort_order', 'id')
        return Response(
            PaymentAccountSerializer(qs, many=True, context={'request': request}).data
        )

    def post(self, request):
        serializer = PaymentAccountWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        account = serializer.save()
        activity_log(
            request.user, 'settings', 'Payment Account Added',
            target_type='payment_account', target_id=account.id,
            target_label=str(account),
            details={'bank': account.bank_name},
        )
        return Response(
            PaymentAccountSerializer(account, context={'request': request}).data,
            status=status.HTTP_201_CREATED,
        )


class AdminPaymentAccountDetailView(APIView):
    """PATCH to edit, DELETE to remove. Staff only."""

    permission_classes = [CanViewLedger]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def patch(self, request, pk):
        account = get_object_or_404(PaymentAccount, pk=pk)
        serializer = PaymentAccountWriteSerializer(
            account, data=request.data, partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        activity_log(
            request.user, 'settings', 'Payment Account Updated',
            target_type='payment_account', target_id=account.id,
            target_label=str(account),
        )
        return Response(
            PaymentAccountSerializer(account, context={'request': request}).data
        )

    def delete(self, request, pk):
        account = get_object_or_404(PaymentAccount, pk=pk)
        label = str(account)
        account.delete()
        activity_log(
            request.user, 'settings', 'Payment Account Deleted',
            target_type='payment_account', target_id=pk, target_label=label,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)
