/* Supabase 設定（phase 2 真同步）。
   留空 = demo mode（資料只存呢部機嘅 localStorage，假學生）。
   publishable key（sb_publishable_ 開頭）係設計嚟公開放喺網頁嘅，本身冇權限，
   要配合老師登入同 RLS 先讀到資料。
   絕對唔好填 secret key（sb_secret_，即舊 service_role）——嗰條係管理員鑰匙，唔可以放喺網頁。 */
window.APP_CONFIG = {
  supabaseUrl: 'https://odjvfrrghlvakulqabcz.supabase.co',
  supabaseAnonKey: 'sb_publishable_1D-lcv3CFnQ6mmkWAZw83A_ekjzjhKY'
};
