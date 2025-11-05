import React, { useState, useEffect, createContext, useContext, useCallback, useRef, lazy, Suspense } from 'react';
import { User, UserRole, CartItem, Product, Zone, Order, OrderStatus, Banner, SystemMode, ShippingMethod, ChatConversation, ChatMessage, Category, Promotion, Area } from './types';
import * as api from './firebaseService';

import AuthScreen from './components/AuthScreen';

const CustomerStorefront = lazy(() => import('./components/CustomerStorefront'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const VendorPanel = lazy(() => import('./components/VendorPanel'));
const DeliveryPanel = lazy(() => import('./components/DeliveryPanel'));

// --- IndexedDB Cache Helpers ---
const dbName = 'EBM_Cache';
const version = 1;

const openDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, version);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
        request.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            const stores = ['products', 'categories', 'banners', 'promotions', 'users'];
            stores.forEach(storeName => {
                if (!db.objectStoreNames.contains(storeName)) {
                    db.createObjectStore(storeName, { keyPath: 'id' });
                }
            });
        };
    });
};

async function getFromCache<T>(storeName: string): Promise<T[]> {
    try {
        const db = await openDB();
        const transaction = db.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.getAll();
        return new Promise<T[]>((resolve, reject) => {
            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result as T[]);
        });
    } catch (error) {
        console.error(`Failed to get ${storeName} from IndexedDB:`, error);
        return [];
    }
}

const saveToCache = async (storeName: string, data: any[]): Promise<void> => {
    try {
        if (!data || data.length === 0) return;
        const db = await openDB();
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        store.clear();
        data.forEach(item => {
            if (item && item.id) {
                store.put(item);
            }
        });
        return new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
        });
    } catch (error) {
        console.error(`Failed to save ${storeName} to IndexedDB:`, error);
    }
};

// --- NEW: Image Processing Helper ---
const convertImageUrlsToBase64 = async (items: any[]): Promise<any[]> => {
    const processedItems = await Promise.all(
        items.map(async (item) => {
            const newItem = { ...item };
            const imageUrlFields = ['imageUrl', 'bannerImageUrl', 'avatar', 'idCardImageUrl', 'licenseImageUrl'];
            
            for (const field of imageUrlFields) {
                if (newItem[field] && typeof newItem[field] === 'string' && newItem[field].startsWith('http')) {
                    try {
                        const response = await fetch(newItem[field]);
                        if (!response.ok) throw new Error(`Image fetch failed for ${newItem[field]}`);
                        const blob = await response.blob();
                        const base64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onloadend = () => resolve(reader.result as string);
                            reader.onerror = reject;
                            reader.readAsDataURL(blob);
                        });
                        newItem[field] = base64;
                    } catch (error) {
                        console.warn(`Could not convert image to base64 for item ${newItem.id}, field ${field}. Using original URL.`, error);
                    }
                }
            }
            return newItem;
        })
    );
    return processedItems;
};
// --- End Helpers ---


interface ToastMessage {
  id: number;
  message: string;
}

interface AppContextType {
  currentUser: User | null;
  login: (user: User) => void;
  logout: () => void;
  cart: CartItem[];
  addToCart: (product: Product, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  updateCartItemQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  currentZone: Zone | null;
  setCurrentZone: (zone: Zone) => void;
  showToast: (message: string) => void;

  users: User[];
  products: Product[];
  orders: Order[];
  zones: Zone[];
  areas: Area[];
  categories: Category[]; // Added categories
  banners: Banner[];
  promotions: Promotion[];
  shippingMethods: ShippingMethod[];
  chatConversations: ChatConversation[];
  systemMode: SystemMode;
  isDataLoaded: boolean;

  getDistributorForZone: (zoneId: string) => User | null;
  getDistributorName: (distributorId: string) => string;

  addUser: (user: Omit<User, 'id' | 'avatar'>) => Promise<User>;
  updateUser: (user: User) => Promise<void>;
  deleteUser: (userId: string) => Promise<void>;
  
  addProduct: (product: Omit<Product, 'id'>) => Promise<void>;
  updateProduct: (product: Product) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  
  addOrder: (order: Omit<Order, 'id' | 'orderDate' | 'status'>) => Promise<void>;
  updateOrder: (order: Order) => Promise<void>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;

  addZone: (zoneName: string) => Promise<void>;
  updateZone: (zone: Zone) => Promise<void>;
  deleteZone: (zoneId: string) => Promise<void>;

  addArea: (area: Omit<Area, 'id'>) => Promise<void>;
  updateArea: (area: Area) => Promise<void>;
  deleteArea: (areaId: string) => Promise<void>;

  addCategory: (category: Omit<Category, 'id'>) => Promise<void>; // Added addCategory
  updateCategory: (category: Category) => Promise<void>; // Added updateCategory
  deleteCategory: (categoryId: string) => Promise<void>; // Added deleteCategory

  addBanner: (banner: Omit<Banner, 'id'>) => Promise<void>;
  updateBanner: (banner: Banner) => Promise<void>;
  deleteBanner: (bannerId: string) => Promise<void>;

  addPromotion: (promotion: Omit<Promotion, 'id'>) => Promise<void>;
  updatePromotion: (promotion: Promotion) => Promise<void>;
  deletePromotion: (promotionId: string) => Promise<void>;

  addShippingMethod: (method: Omit<ShippingMethod, 'id'>) => Promise<void>;
  updateShippingMethod: (method: ShippingMethod) => Promise<void>;
  deleteShippingMethod: (methodId: string) => Promise<void>;

  setSystemMode: (mode: SystemMode) => void;
  sendMessage: (customerId: string, message: ChatMessage) => Promise<void>;
}

const AppContext = createContext<AppContextType | null>(null);
export const useAppContext = () => {
    const context = useContext(AppContext);
    if (!context) {
        throw new Error('useAppContext must be used within an AppProvider');
    }
    return context;
};

const App: React.FC = () => {
  // Use function form of useState to read from localStorage only once at initialization
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const stored = localStorage.getItem('currentUser');
    return stored ? JSON.parse(stored) : null;
  });
  const [cart, setCart] = useState<CartItem[]>(() => {
    const stored = localStorage.getItem('cart');
    return stored ? JSON.parse(stored) : [];
  });
  const [currentZone, setCurrentZoneState] = useState<Zone | null>(() => {
    const stored = localStorage.getItem('currentZone');
    return stored ? JSON.parse(stored) : null;
  });
  const [systemMode, setSystemModeState] = useState<SystemMode>(() => {
    const stored = localStorage.getItem('systemMode');
    return stored ? (stored as SystemMode) : SystemMode.MULTI_DISTRIBUTOR;
  });
  
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Data states
  const [users, setUsers] = useState<User[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([]);
  const [chatConversations, setChatConversations] = useState<ChatConversation[]>([]);
  const [isDataLoaded, setIsDataLoaded] = useState(false);

  // This effect runs once on mount to load from cache for an instant UI
  useEffect(() => {
    const loadFromCache = async () => {
        console.log("Attempting to load data from cache for instant render...");
        const [cachedProducts, cachedCategories, cachedBanners, cachedPromotions] = await Promise.all([
            getFromCache<Product>('products'),
            getFromCache<Category>('categories'),
            getFromCache<Banner>('banners'),
            getFromCache<Promotion>('promotions'),
        ]);

        let isCachePopulated = false;

        if (cachedProducts.length > 0) {
            setProducts(cachedProducts);
            isCachePopulated = true;
        }
        if (cachedCategories.length > 0) {
            setCategories(cachedCategories);
            isCachePopulated = true;
        }
        if (cachedBanners.length > 0) {
            setBanners(cachedBanners);
            isCachePopulated = true;
        }
        if (cachedPromotions.length > 0) {
            setPromotions(cachedPromotions);
        }
        
        if (isCachePopulated) {
            setIsDataLoaded(true);
            console.log("UI rendered from cached data. Firebase will sync in background.");
        }
    };

    loadFromCache();
  }, []);


  useEffect(() => {
    const setupListeners = async () => {
        await api.checkAndSeedData();

        const unsubscribers = [
            api.listenToData('users', async (data: User[]) => {
                const processedData = await convertImageUrlsToBase64(data);
                setUsers(processedData);
            }),
            api.listenToData('products', async (data: Product[]) => {
                const processedData = await convertImageUrlsToBase64(data);
                setProducts(processedData);
                await saveToCache('products', processedData);
                if (!isDataLoaded && processedData.length > 0) setIsDataLoaded(true);
            }),
            api.listenToData('orders', setOrders),
            api.listenToData('zones', (data) => {
                setZones(data);
                if (data.length > 0 && !localStorage.getItem('currentZone')) {
                    const newZone = data[0];
                    setCurrentZoneState(newZone);
                    localStorage.setItem('currentZone', JSON.stringify(newZone));
                }
            }),
            api.listenToData('areas', setAreas),
            api.listenToData('categories', async (data: Category[]) => {
                const processedData = await convertImageUrlsToBase64(data);
                setCategories(processedData);
                await saveToCache('categories', processedData);
            }),
            api.listenToData('banners', async (data: Banner[]) => {
                const processedData = await convertImageUrlsToBase64(data);
                setBanners(processedData);
                await saveToCache('banners', processedData);
            }),
            api.listenToData('promotions', async (data: Promotion[]) => {
                const processedData = await convertImageUrlsToBase64(data);
                setPromotions(processedData);
                await saveToCache('promotions', processedData);
            }),
            api.listenToData('shippingMethods', setShippingMethods),
            api.listenToData('chatConversations', setChatConversations),
        ];

        return () => {
            unsubscribers.forEach(unsubscribe => unsubscribe());
        };
    }
    
    const unsubscribePromise = setupListeners();

    return () => {
      unsubscribePromise.then(cleanup => cleanup && cleanup());
    };
  }, [isDataLoaded]);
  
  const login = useCallback((user: User) => {
    setCurrentUser(user);
    localStorage.setItem('currentUser', JSON.stringify(user));
  }, []);

  useEffect(() => {
    if (currentUser) {
        const latestUserData = users.find(u => u.id === currentUser.id);
        if (latestUserData && JSON.stringify(latestUserData) !== JSON.stringify(currentUser)) {
            login(latestUserData);
        }
    }
  }, [users, currentUser, login]);

  const logout = useCallback(() => {
    setCurrentUser(null);
    setCart([]);
    localStorage.removeItem('currentUser');
    localStorage.removeItem('cart');
  }, []);

  const addToCart = useCallback((product: Product, quantity: number = 1) => {
    setCart(prevCart => {
      const existingItem = prevCart.find(item => item.id === product.id);
      let newCart;
      if (existingItem) {
        newCart = prevCart.map(item =>
          item.id === product.id ? { ...item, quantity: item.quantity + quantity } : item
        );
      } else {
        newCart = [...prevCart, { ...product, quantity }];
      }
      localStorage.setItem('cart', JSON.stringify(newCart));
      return newCart;
    });
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setCart(prevCart => {
      const newCart = prevCart.filter(item => item.id !== productId);
      localStorage.setItem('cart', JSON.stringify(newCart));
      return newCart;
    });
  }, []);

  const updateCartItemQuantity = useCallback((productId: string, quantity: number) => {
    setCart(prevCart => {
      let newCart;
      if (quantity <= 0) {
        newCart = prevCart.filter(item => item.id !== productId);
      } else {
        newCart = prevCart.map(item =>
          item.id === productId ? { ...item, quantity } : item
        );
      }
      localStorage.setItem('cart', JSON.stringify(newCart));
      return newCart;
    });
  }, []);

  const clearCart = useCallback(() => { setCart([]); localStorage.removeItem('cart'); }, []);

  const showToast = useCallback((message: string) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message }]);
    setTimeout(() => {
        setToasts(prev => prev.filter(toast => toast.id !== id));
    }, 3000);
  }, []);

  const setCurrentZone = useCallback((zone: Zone) => {
    setCurrentZoneState(zone);
    localStorage.setItem('currentZone', JSON.stringify(zone));
    setCart([]);
    localStorage.removeItem('cart');
    showToast(`Shopping in ${zone.name}. Cart has been cleared.`);
  }, [showToast]);

  // --- ASYNC CRUD Functions ---
  const addUser = useCallback(async (user: Omit<User, 'id' | 'avatar'>): Promise<User> => { return await api.addUser(user); }, []);
  const updateUser = useCallback(async (user: User) => { await api.updateUser(user); }, []);
  const deleteUser = useCallback(async (userId: string) => { await api.deleteUser(userId); }, []);

  const addProduct = useCallback(async (product: Omit<Product, 'id'>) => { await api.addProduct(product); }, []);
  const updateProduct = useCallback(async (product: Product) => { await api.updateProduct(product); }, []);
  const deleteProduct = useCallback(async (productId: string) => { await api.deleteProduct(productId); }, []);
  
  const addOrder = useCallback(async (order: Omit<Order, 'id' | 'orderDate' | 'status'>) => { await api.addOrder(order); }, []);
  const updateOrder = useCallback(async (order: Order) => { await api.updateOrder(order); }, []);
  const updateOrderStatus = useCallback(async (orderId: string, status: OrderStatus) => { await api.updateOrderStatus(orderId, status); }, []);
  
  const addZone = useCallback(async (name: string) => { await api.addZone(name); }, []);
  const updateZone = useCallback(async (zone: Zone) => { await api.updateZone(zone); }, []);
  const deleteZone = useCallback(async (zoneId: string) => { await api.deleteZone(zoneId); }, []);

  const addArea = useCallback(async (area: Omit<Area, 'id'>) => { await api.addArea(area); }, []);
  const updateArea = useCallback(async (area: Area) => { await api.updateArea(area); }, []);
  const deleteArea = useCallback(async (areaId: string) => { await api.deleteArea(areaId); }, []);

  // Added category CRUD operations
  const addCategory = useCallback(async (category: Omit<Category, 'id'>) => { await api.addCategory(category); }, []);
  const updateCategory = useCallback(async (category: Category) => { await api.updateCategory(category); }, []);
  const deleteCategory = useCallback(async (categoryId: string) => { await api.deleteCategory(categoryId); }, []);

  const addBanner = useCallback(async (banner: Omit<Banner, 'id'>) => { await api.addBanner(banner); }, []);
  const updateBanner = useCallback(async (banner: Banner) => { await api.updateBanner(banner); }, []);
  const deleteBanner = useCallback(async (bannerId: string) => { await api.deleteBanner(bannerId); }, []);

  const addPromotion = useCallback(async (promotion: Omit<Promotion, 'id'>) => { await api.addPromotion(promotion); }, []);
  const updatePromotion = useCallback(async (promotion: Promotion) => { await api.updatePromotion(promotion); }, []);
  const deletePromotion = useCallback(async (promotionId: string) => { await api.deletePromotion(promotionId); }, []);

  const addShippingMethod = useCallback(async (method: Omit<ShippingMethod, 'id'>) => { await api.addShippingMethod(method); }, []);
  const updateShippingMethod = useCallback(async (method: ShippingMethod) => { await api.updateShippingMethod(method); }, []);
  const deleteShippingMethod = useCallback(async (methodId: string) => { await api.deleteShippingMethod(methodId); }, []);
  
  const setSystemMode = useCallback((mode: SystemMode) => { setSystemModeState(mode); localStorage.setItem('systemMode', mode); }, []);
  
  const sendMessage = useCallback(async (customerId: string, message: ChatMessage) => { await api.sendMessage(customerId, message); }, []);
  

  const getDistributorForZone = useCallback((zoneId: string): User | null => {
    return users.find(u => u.role === UserRole.DISTRIBUTOR && u.zoneId === zoneId) || null;
  }, [users]);
  
  const getDistributorName = useCallback((distributorId: string): string => {
    const distributor = users.find(u => u.id === distributorId && u.role === UserRole.DISTRIBUTOR);
    return distributor ? distributor.name : 'N/A';
  }, [users]);

  const renderPanel = () => {
    if (!currentUser) return <AuthScreen />;
    switch (currentUser.role) {
      case UserRole.ADMIN: return <AdminPanel />;
      case UserRole.DISTRIBUTOR: return <VendorPanel />;
      case UserRole.DELIVERY: return <DeliveryPanel />;
      case UserRole.CUSTOMER: return <CustomerStorefront />;
      default: return <AuthScreen />;
    }
  };

  if (currentUser && !currentZone) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-100"><p className="text-xl text-gray-600 animate-pulse">Initializing your experience...</p></div>;
  }

  const contextValue: AppContextType = {
    currentUser, login, logout, cart, addToCart, removeFromCart, updateCartItemQuantity, clearCart, currentZone, setCurrentZone, showToast,
    users, products, orders, zones, areas, categories, banners, promotions,
    shippingMethods, chatConversations, systemMode,
    getDistributorForZone, getDistributorName, addUser, updateUser, deleteUser, addProduct, updateProduct, deleteProduct, addOrder, updateOrder, updateOrderStatus,
    addZone, updateZone, deleteZone,
    addArea, updateArea, deleteArea,
    addCategory, updateCategory, deleteCategory, // Added category CRUD to context
    addBanner, updateBanner, deleteBanner,
    addPromotion, updatePromotion, deletePromotion,
    addShippingMethod, updateShippingMethod, deleteShippingMethod, setSystemMode, sendMessage,
    isDataLoaded,
  };

  return (
    <AppContext.Provider value={contextValue}>
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-gray-100"><p className="text-xl text-gray-600 animate-pulse">Loading application...</p></div>}>
        <div className="min-h-screen">
          {renderPanel()}
        </div>
      </Suspense>
      <div className="fixed top-5 right-5 z-[100] space-y-2">
        {toasts.map(toast => (
          <div key={toast.id} className="bg-green-500 text-white py-2 px-4 rounded-lg shadow-lg animate-fade-in-out">
            {toast.message}
          </div>
        ))}
      </div>
      <style>{`.animate-fade-in-out { animation: fade-in-out 3s ease-in-out forwards; } @keyframes fade-in-out { 0%, 100% { opacity: 0; transform: translateY(-20px); } 10%, 90% { opacity: 1; transform: translateY(0); }}`}</style>
    </AppContext.Provider>
  );
};

export default App;
