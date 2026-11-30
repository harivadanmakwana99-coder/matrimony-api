import type {
  BasicInfoDto,
  CareerDto,
  EducationLevel,
  Gender,
  Gol,
  LANGUAGES_SPOKEN,
  MaritalStatus,
  ModerationStatus,
  PersonalDto,
  PhotoVisibility,
  PreferencesDto,
  Profession,
  ProfileSort,
  Religion,
} from '@/shared';
import type { Page, PageRequest } from '@/modules/users/user.types';

export type BasicSection = Omit<BasicInfoDto, 'age' | 'fullName'>;
export type CareerSection = CareerDto;
export type PersonalSection = PersonalDto;
export type PreferencesSection = PreferencesDto;

export interface ProfileSections {
  basic: BasicSection | null;
  career: CareerSection | null;
  personal: PersonalSection | null;
  preferences: PreferencesSection | null;
}
export type SectionName = keyof ProfileSections;

/** Private, full profile (never returned to other members directly). */
export interface ProfileRecord extends ProfileSections {
  userId: string;
  isVerified: boolean;
  verifiedAt: Date | null;
  verifiedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Public projection used for search & cards. Stored separately so listing
 * queries physically cannot return private fields.
 */
export interface PublicProfileRow {
  userId: string;
  displayName: string;
  gender: Gender;
  dateOfBirth: string;
  heightCm: number;
  maritalStatus: MaritalStatus;
  city: string;
  state: string;
  country: string;
  highestEducation: EducationLevel | null;
  profession: Profession | null;
  religion: Religion | null;
  gol: Gol | null;
  community: string | null;
  motherTongue: (typeof LANGUAGES_SPOKEN)[number] | null;
  shortIntro: string | null;
  isVerified: boolean;
  isSearchable: boolean;
  completionPercent: number;
  primaryPhotoPath: string | null;
  photoVisibility: PhotoVisibility;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProfileSearchCriteria {
  gender: Gender;
  excludeUserIds: string[];
  ageMin?: number;
  ageMax?: number;
  heightMin?: number;
  heightMax?: number;
  city?: string;
  state?: string;
  community?: string;
  educations?: EducationLevel[];
  professions?: Profession[];
  maritalStatuses?: MaritalStatus[];
  religions?: Religion[];
  gol?: Gol;
  motherTongue?: (typeof LANGUAGES_SPOKEN)[number];
  /** city OR state matches any of these (case-insensitive) */
  locations?: string[];
  sort: ProfileSort;
  now: Date;
}

export interface ProfileRepository {
  get(userId: string): Promise<ProfileRecord | null>;
  saveSection<K extends SectionName>(userId: string, section: K, data: NonNullable<ProfileSections[K]>): Promise<void>;
  setVerified(userId: string, verified: boolean, by: string, at: Date): Promise<void>;
  /** Upsert (or remove with null) the public projection. */
  savePublicRow(userId: string, row: Omit<PublicProfileRow, 'createdAt' | 'updatedAt'> | null): Promise<void>;
  getPublicRow(userId: string): Promise<PublicProfileRow | null>;
  getPublicRows(userIds: string[]): Promise<Map<string, PublicProfileRow>>;
  /** Only rows with isSearchable=true are considered. */
  search(criteria: ProfileSearchCriteria, page: PageRequest): Promise<Page<PublicProfileRow>>;
  delete(userId: string): Promise<void>;
}

// ------------------------------------------------------------------ media

export interface PhotoRecord {
  id: string;
  userId: string;
  storagePath: string;
  contentType: string;
  sizeBytes: number;
  isPrimary: boolean;
  sortOrder: number;
  moderationStatus: ModerationStatus;
  moderatedBy: string | null;
  moderatedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
}

export type PhotoPatch = Partial<
  Pick<PhotoRecord, 'isPrimary' | 'sortOrder' | 'moderationStatus' | 'moderatedBy' | 'moderatedAt' | 'rejectionReason'>
>;

export interface PhotoRepository {
  listByUser(userId: string): Promise<PhotoRecord[]>;
  get(id: string): Promise<PhotoRecord | null>;
  create(photo: PhotoRecord): Promise<void>;
  update(id: string, patch: PhotoPatch): Promise<void>;
  delete(id: string): Promise<void>;
  listByStatus(status: ModerationStatus, page: PageRequest): Promise<Page<PhotoRecord>>;
}

export interface DocumentRecord {
  id: string;
  userId: string;
  storagePath: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  moderationStatus: ModerationStatus;
  moderatedBy: string | null;
  moderatedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
}

export type DocumentPatch = Partial<Pick<DocumentRecord, 'moderationStatus' | 'moderatedBy' | 'moderatedAt' | 'rejectionReason'>>;

/** One biodata document per user (replacing deletes the previous one). */
export interface DocumentRepository {
  getByUser(userId: string): Promise<DocumentRecord | null>;
  get(id: string): Promise<DocumentRecord | null>;
  create(doc: DocumentRecord): Promise<void>;
  update(id: string, patch: DocumentPatch): Promise<void>;
  delete(id: string): Promise<void>;
  listByStatus(status: ModerationStatus, page: PageRequest): Promise<Page<DocumentRecord>>;
}
