import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  View,
  type KeyboardEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from "react-native";

/**
 * With Android edge-to-edge enabled the window is NOT resized when the IME
 * opens, so `adjustResize` / KeyboardAvoidingView("height") do nothing.
 * These helpers react to keyboard events directly.
 */
const SHOW_EVENT = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
const HIDE_EVENT = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(SHOW_EVENT, (event: KeyboardEvent) =>
      setHeight(event.endCoordinates.height),
    );
    const hide = Keyboard.addListener(HIDE_EVENT, () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

type Measurable = {
  measureInWindow?: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
};

type Props = ScrollViewProps & { extraOffset?: number };
type ScrollViewRef = ComponentRef<typeof ScrollView>;

/** ScrollView that pads for the keyboard and scrolls the focused input above it. */
export const KeyboardAwareScrollView = forwardRef<ScrollViewRef, Props>(
  function KeyboardAwareScrollView(
    { children, onScroll, extraOffset = 28, scrollEventThrottle, ...rest },
    ref,
  ) {
    const inner = useRef<ScrollViewRef>(null);
    useImperativeHandle(ref, () => inner.current as ScrollViewRef);
    const scrollY = useRef(0);
    const keyboardTop = useRef<number | null>(null);
    const [keyboardHeight, setKeyboardHeight] = useState(0);

    useEffect(() => {
      const reveal = () => {
        const top = keyboardTop.current;
        const input = TextInput.State.currentlyFocusedInput?.() as Measurable | null | undefined;
        if (top === null || !input?.measureInWindow || !inner.current) return;
        input.measureInWindow((_x, y, _width, height) => {
          const overlap = y + height + extraOffset - top;
          if (overlap > 0)
            inner.current?.scrollTo({ y: scrollY.current + overlap, animated: true });
        });
      };
      const show = Keyboard.addListener(SHOW_EVENT, (event: KeyboardEvent) => {
        keyboardTop.current = event.endCoordinates.screenY;
        setKeyboardHeight(event.endCoordinates.height);
        // Wait one frame so the bottom spacer is laid out and the scroll range grows.
        setTimeout(reveal, 80);
      });
      const hide = Keyboard.addListener(HIDE_EVENT, () => {
        keyboardTop.current = null;
        setKeyboardHeight(0);
      });
      return () => {
        show.remove();
        hide.remove();
      };
    }, [extraOffset]);

    const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = event.nativeEvent.contentOffset.y;
      onScroll?.(event);
    };

    return (
      <ScrollView
        ref={inner}
        keyboardShouldPersistTaps="handled"
        {...rest}
        onScroll={handleScroll}
        scrollEventThrottle={scrollEventThrottle ?? 16}
      >
        {children}
        {keyboardHeight > 0 ? <View style={{ height: keyboardHeight }} /> : null}
      </ScrollView>
    );
  },
);
