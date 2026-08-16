import mongoose from 'mongoose';

const fileItemSchema = new mongoose.Schema({
  originalName: {
    type: String,
    required: true
  },
  key: {
    type: String,
    required: true
  },
  url: {
    type: String,
    required: true
  },
  size: {
    type: Number,
    required: true
  },
  mimeType: {
    type: String,
    default: 'application/octet-stream'
  },
  r2ETag: {
    type: String
  }
});

const dropSchema = new mongoose.Schema(
  {
    pin: {
      type: String,
      required: true,
      unique: true,
      index: true,
      length: 6
    },
    type: {
      type: String,
      enum: ['files', 'text'],
      required: true
    },
    visibility: {
      type: String,
      enum: ['public', 'private', 'restricted'],
      default: 'public'
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    files: [fileItemSchema],
    textContent: {
      type: String,
      default: ''
    },
    textTitle: {
      type: String,
      default: 'Untitled Snippet'
    },
    syntax: {
      type: String,
      default: 'plaintext'
    },
    totalSizeBytes: {
      type: Number,
      required: true,
      default: 0
    },
    burnAfterRead: {
      type: Boolean,
      default: false
    },
    downloadCount: {
      type: Number,
      default: 0
    },
    pinLockHash: {
      type: String,
      default: null
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true
    },
    clientIpHash: {
      type: String,
      select: false
    }
  },
  {
    timestamps: true
  }
);

// Compound index for cron cleanup queries: active expired drops
dropSchema.index({ expiresAt: 1, isDeleted: 1 });

export const Drop = mongoose.model('Drop', dropSchema);
