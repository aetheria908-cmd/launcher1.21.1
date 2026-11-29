import java.io.File;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;

/**
 * Instala OptiFine SIN ventana, usando el propio instalador oficial (optifine.Installer.doInstall).
 * Uso: java -cp <carpeta de esta clase> AetheriaOptifine <OptiFine.jar> <carpeta .minecraft>
 * Códigos de salida: 0 = instalado · 2 = error al instalar · 3 = este OptiFine no tiene doInstall(File)
 */
public class AetheriaOptifine {
    public static void main(String[] args) {
        if (args.length < 2) { System.err.println("Uso: AetheriaOptifine <OptiFine.jar> <.minecraft>"); System.exit(1); }
        try {
            File jar = new File(args[0]);
            File dir = new File(args[1]);
            URLClassLoader cl = new URLClassLoader(new URL[] { jar.toURI().toURL() }, AetheriaOptifine.class.getClassLoader());
            Class<?> c = cl.loadClass("optifine.Installer");
            Method m;
            try {
                m = c.getMethod("doInstall", File.class);
            } catch (NoSuchMethodException e) {
                StringBuilder sb = new StringBuilder("AETHERIA_NO_DOINSTALL metodos estaticos:");
                for (Method x : c.getDeclaredMethods()) if (Modifier.isStatic(x.getModifiers())) sb.append(' ').append(x.getName());
                System.out.println(sb);
                System.exit(3);
                return;
            }
            m.invoke(null, dir);
            System.out.println("AETHERIA_OK");
            System.exit(0);
        } catch (java.lang.reflect.InvocationTargetException e) {
            Throwable t = e.getCause() != null ? e.getCause() : e;
            t.printStackTrace();
            System.out.println("AETHERIA_ERROR " + t);
            System.exit(2);
        } catch (Throwable t) {
            t.printStackTrace();
            System.out.println("AETHERIA_ERROR " + t);
            System.exit(2);
        }
    }
}
