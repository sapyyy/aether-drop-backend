import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  action: {
    type: String,
    required: true
  },
  details: {
    type: String,
    required: true
  },
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  actorRole: {
    type: String,
    default: 'system'
  },
  ipAddress: {
    type: String
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

const systemMetricSchema = new mongoose.Schema(
  {
    totalStorageUsedBytes: {
      type: Number,
      default: 0
    },
    totalFilesCount: {
      type: Number,
      default: 0
    },
    totalTextCount: {
      type: Number,
      default: 0
    },
    totalUsersCount: {
      type: Number,
      default: 0
    },
    totalReclaimedBytesAllTime: {
      type: Number,
      default: 0
    },
    lastCronRunAt: {
      type: Date
    },
    lastCronReclaimedBytes: {
      type: Number,
      default: 0
    },
    lastCronPurgedCount: {
      type: Number,
      default: 0
    },
    auditLogs: [auditLogSchema]
  },
  {
    timestamps: true
  }
);

export const SystemMetric = mongoose.model('SystemMetric', systemMetricSchema);
