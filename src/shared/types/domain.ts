import type {
  AccessRequestStatus,
  AccountStatus,
  ContactVisibility,
  ContentSlug,
  EducationLevel,
  FamilyType,
  Gender,
  Gol,
  IncomeRange,
  Language,
  MaritalStatus,
  ModerationStatus,
  NotificationType,
  PhotoVisibility,
  Profession,
  ProfileCreatedBy,
  ProfileStep,
  ProfileVisibility,
  Religion,
  ReportReason,
  ReportStatus,
  Role,
  SpokenLanguage,
} from '../constants/enums';
import type { ErrorCode } from '../constants/errorCodes';

/** ISO-8601 timestamp string */
type Iso = string;

// =================================================================== profile (own)

export interface BasicInfoDto {
  fullName: string;
  displayName: string | null;
  gender: Gender;
  dateOfBirth: string; // YYYY-MM-DD
  age: number;
  heightCm: number;
  maritalStatus: MaritalStatus;
  city: string;
  state: string;
  country: string;
  profileCreatedBy: ProfileCreatedBy;
}

export interface CareerDto {
  highestEducation: EducationLevel;
  educationDetails: string | null;
  college: string | null;
  profession: Profession;
  jobTitle: string | null;
  company: string | null;
  annualIncome: IncomeRange;
  workLocation: string | null;
}

export interface PersonalDto {
  religion: Religion;
  /** null only for profiles saved before the field existed */
  gol: Gol | null;
  community: string | null;
  motherTongue: SpokenLanguage;
  languagesKnown: SpokenLanguage[];
  familyType: FamilyType;
  fatherOccupation: string | null;
  motherOccupation: string | null;
  siblings: string | null;
  nativePlace: string | null;
  familyDetails: string | null;
  aboutMe: string;
}

export interface PreferencesDto {
  ageMin: number;
  ageMax: number;
  heightMinCm: number | null;
  heightMaxCm: number | null;
  educations: EducationLevel[];
  professions: Profession[];
  maritalStatuses: MaritalStatus[];
  religions: Religion[];
  locations: string[];
  partnerExpectations: string | null;
  lifeGoals: string | null;
  marriageExpectations: string | null;
  additionalPreferences: string | null;
}

export interface PhotoDto {
  id: string;
  /** Short-lived signed URL (≈1h). Never cache beyond expiry. */
  url: string;
  isPrimary: boolean;
  sortOrder: number;
  moderationStatus: ModerationStatus;
  createdAt: Iso;
}

export interface BiodataDocumentDto {
  id: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  moderationStatus: ModerationStatus;
  uploadedAt: Iso;
}

export interface ProfileCompletionDto {
  /** 0–100 */
  percent: number;
  steps: Record<ProfileStep, boolean>;
  /** Visible in search: steps basic+career+personal done, account verified & active, visibility ALL_MEMBERS. */
  isSearchable: boolean;
}

export interface MyProfileDto {
  userId: string;
  account: { email: string; mobile: string };
  basic: BasicInfoDto | null;
  career: CareerDto | null;
  personal: PersonalDto | null;
  preferences: PreferencesDto | null;
  photos: PhotoDto[];
  biodata: BiodataDocumentDto | null;
  completion: ProfileCompletionDto;
  /** Admin-verified badge */
  isVerified: boolean;
}

// =================================================================== discovery (other members)

/** The ONLY shape returned in listings. Contains no contact info or private details. */
export interface ProfileCardDto {
  userId: string;
  displayName: string;
  age: number;
  heightCm: number;
  city: string;
  state: string;
  maritalStatus: MaritalStatus;
  gol: Gol | null;
  highestEducation: EducationLevel | null;
  profession: Profession | null;
  /** First ~200 chars of "about me" */
  shortIntro: string | null;
  /** null when the owner's photo visibility hides it from this viewer */
  photoUrl: string | null;
  isVerified: boolean;
}

export interface ViewerAccessDto {
  /** Status of the viewer's most recent request to this profile, if any. */
  status: AccessRequestStatus | null;
  requestId: string | null;
  canRequest: boolean;
  /** Why a new request isn't possible right now (translate via errors.<CODE>). */
  blockedReason: ErrorCode | null;
  /** When the cooldown ends, if blockedReason === REQUEST_COOLDOWN */
  retryAfter: Iso | null;
}

export interface PublicProfileDto extends ProfileCardDto {
  aboutMe: string | null;
  religion: Religion | null;
  community: string | null;
  motherTongue: SpokenLanguage | null;
  /**
   * ALL photos (signed URLs) — only for the owner or a member with approved access.
   * Everyone else gets [] and sees just the main photo (card `photoUrl`), or nothing
   * when the admin setting photosBeforeApproval = NONE.
   */
  photos: string[];
  /** How many photos the member has (so the UI can say "2 more after approval"). */
  totalPhotos: number;
  hasBiodata: boolean;
  joinedAt: Iso;
  access: ViewerAccessDto;
}

/** Full protected biodata — only for the owner or an approved grantee. */
export interface BiodataViewDto {
  profile: PublicProfileDto;
  basic: BasicInfoDto;
  career: CareerDto | null;
  personal: PersonalDto | null;
  preferences: PreferencesDto | null;
  /** Each field is null unless the owner opted to share it with approved members. */
  contact: { mobile: string | null; email: string | null };
  hasDocument: boolean;
  grantedAt: Iso | null;
}

export interface SignedUrlDto {
  url: string;
  expiresAt: Iso;
}

// =================================================================== access requests

export interface AccessRequestDto {
  id: string;
  status: AccessRequestStatus;
  message: string | null;
  createdAt: Iso;
  respondedAt: Iso | null;
  cancelledAt: Iso | null;
  revokedAt: Iso | null;
  /** The OTHER party's public card (requester for received, owner for sent). null if unavailable. */
  counterpart: ProfileCardDto | null;
}

// =================================================================== notifications

export interface NotificationDto {
  id: string;
  type: NotificationType;
  actor: { userId: string; displayName: string } | null;
  entityType: 'ACCESS_REQUEST' | 'PROFILE' | 'PHOTO' | 'DOCUMENT' | 'ACCOUNT' | null;
  entityId: string | null;
  data: Record<string, string | number | boolean | null>;
  readAt: Iso | null;
  createdAt: Iso;
}

// =================================================================== dashboard

export interface DashboardSummaryDto {
  completion: ProfileCompletionDto;
  counts: {
    receivedPending: number;
    sentPending: number;
    /** people you have granted access to (active) */
    grantedByMe: number;
    /** biodatas you can view (active) */
    grantedToMe: number;
    unreadNotifications: number;
  };
  suggested: ProfileCardDto[];
  recent: ProfileCardDto[];
}

// =================================================================== privacy

export interface PrivacySettingsDto {
  profileVisibility: ProfileVisibility;
  photoVisibility: PhotoVisibility;
  mobileVisibility: ContactVisibility;
  emailVisibility: ContactVisibility;
  allowAccessRequests: boolean;
  emailNotifications: boolean;
}

// =================================================================== content & i18n

export interface ContentPageDto {
  slug: ContentSlug;
  title: Record<Language, string>;
  body: Record<Language, string>;
  updatedAt: Iso | null;
}

export interface TranslationOverridesDto {
  locale: Language;
  overrides: Record<string, string>;
  updatedAt: Iso | null;
}

// =================================================================== admin

export interface AdminStatsDto {
  users: { total: number; active: number; deactivated: number; suspended: number; deleted: number };
  profiles: { male: number; female: number; searchable: number; verified: number };
  registrations: { last7Days: number; last30Days: number };
  moderation: { pendingPhotos: number; pendingDocuments: number };
  reports: { open: number };
  accessRequests: Record<AccessRequestStatus, number>;
}

export interface AdminUserListItemDto {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  status: AccountStatus;
  roles: Role[];
  emailVerified: boolean;
  mobileVerified: boolean;
  gender: Gender | null;
  city: string | null;
  isVerified: boolean;
  completionPercent: number;
  createdAt: Iso;
  lastLoginAt: Iso | null;
}

export interface AdminUserDetailDto {
  user: AdminUserListItemDto;
  profile: MyProfileDto | null;
  privacy: PrivacySettingsDto;
  stats: { sentRequests: number; receivedRequests: number; reportsAgainst: number };
}

export interface AdminPhotoItemDto {
  id: string;
  userId: string;
  userName: string;
  url: string;
  status: ModerationStatus;
  createdAt: Iso;
}

export interface AdminDocumentItemDto {
  id: string;
  userId: string;
  userName: string;
  fileName: string;
  sizeBytes: number;
  status: ModerationStatus;
  createdAt: Iso;
}

export interface AdminReportDto {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  createdAt: Iso;
  reviewedAt: Iso | null;
  resolutionNote: string | null;
  reporter: { id: string; fullName: string; email: string } | null;
  reported: { id: string; fullName: string; email: string; status: AccountStatus } | null;
}

export interface AuditLogDto {
  id: string;
  action: string;
  actorId: string | null;
  targetUserId: string | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: Iso;
}
