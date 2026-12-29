import { api } from './api';

export type ReviewFilter = 'all' | 'verified' | 'public' | '5' | '4' | '3' | '2' | '1';
export type ReportReason = 'ABUSE' | 'FAKE' | 'SPAM' | 'OTHER';

export interface ReviewReplyItem {
  id: string;
  author_name: string;
  author_role: 'CUSTOMER' | 'MERCHANT' | 'SUPERVISOR' | 'ADMIN';
  role_label: string;
  body: string;
  created_at: string;
  can_delete?: boolean;
}

export interface OrderReviewItem {
  id: string;
  review_type: 'order_review';
  order_number?: string;
  customer_name: string;
  is_verified: boolean;
  overall_rating: number;
  food_rating: number;
  packaging_rating: number;
  restaurant_comment?: string;
  merchant_reply?: string;
  merchant_replied_at?: string;
  supervisor_reply?: string;
  supervisor_replied_at?: string;
  replies?: ReviewReplyItem[];
  created_at: string;
}

export interface PublicReviewItem {
  id: string;
  review_type: 'product_review' | 'store_comment';
  customer_name: string;
  is_verified: boolean;
  rating?: number | null;
  comment?: string;
  replies?: ReviewReplyItem[];
  can_delete?: boolean;
  created_at: string;
}

export interface ReviewSummary {
  rating: number;
  rating_count: number;
  comments_count?: number;
  histogram?: Record<string, number>;
  can_rate?: boolean;
}

export const reviewService = {
  getRestaurantReviews(restaurantId: string, filter: ReviewFilter = 'all') {
    return api.get<{
      summary: ReviewSummary;
      order_reviews: OrderReviewItem[];
      public_comments: PublicReviewItem[];
    }>(`/api/v1/reviews/customer/restaurants/${restaurantId}/reviews/`, { filter });
  },

  postStoreComment(restaurantId: string, comment: string) {
    return api.post<PublicReviewItem>(
      `/api/v1/reviews/customer/restaurants/${restaurantId}/comments/`,
      { comment }
    );
  },

  getItemReviews(itemId: string, filter: ReviewFilter = 'all') {
    return api.get<{
      summary: ReviewSummary;
      reviews: PublicReviewItem[];
    }>(`/api/v1/reviews/customer/items/${itemId}/reviews/`, { filter });
  },

  postItemReview(itemId: string, payload: { comment?: string; rating?: number }) {
    return api.post<PublicReviewItem>(
      `/api/v1/reviews/customer/items/${itemId}/reviews/`,
      payload
    );
  },

  submitOrderReview(
    orderId: string,
    payload: {
      food_rating: number;
      packaging_rating: number;
      restaurant_comment?: string;
      delivery_speed_rating: number;
      driver_rating: number;
      driver_comment?: string;
    }
  ) {
    return api.post<OrderReviewItem>(
      `/api/v1/reviews/customer/orders/${orderId}/review/`,
      payload
    );
  },

  postReply(payload: { order_review_id?: string; product_review_id?: string; body: string }) {
    return api.post<ReviewReplyItem>('/api/v1/reviews/replies/', payload);
  },

  deletePublicReview(reviewId: string) {
    return api.delete(`/api/v1/reviews/customer/public/${reviewId}/`);
  },

  deleteReply(replyId: string) {
    return api.delete(`/api/v1/reviews/customer/replies/${replyId}/`);
  },

  reportReview(payload: {
    order_review_id?: string;
    product_review_id?: string;
    reason: ReportReason;
    details?: string;
  }) {
    return api.post('/api/v1/reviews/reports/', payload);
  },
};
